/**
 * `toolchain check` (HEY-683): refuse what cannot be verified, run each check's `pretest` and then its suite ONCE, and answer with one result.
 * NEVER GREEN BY ACCIDENT: the status is the worst of the stages', and a stage that did not run has none.
 */
import { mkdirSync, readdirSync, realpathSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { forwardSignals, runChild, type Cancel } from "./child.ts";
import { doctor, plan, type PlanRequest } from "./commands.ts";
import type { Check, FileIdentity, Problem, Stage, TestCounts, VerificationDocument } from "./document.ts";
import type { Ran } from "./provider.ts";
import { redact } from "./redact.ts";
import { INSIDE_CHECK } from "./rstest-provider.ts";
import { combineStatus, type Status } from "./status.ts";
import { packageManagerOf, readJson, type Manifest } from "./tree.ts";

export type CheckRequest = Omit<PlanRequest, "trustConfig"> & { stdout: 1 | 2 };
export type Checked = { document: VerificationDocument; signal: NodeJS.Signals | null };

/** How many runs' evidence stays under `node_modules/.cache/toolchain`. */
const RUNS_KEPT = 20;

/** An empty directory for this run's evidence, its name sorting by time. */
function evidenceDirectory(root: string): string {
  const cache = join(root, "node_modules", ".cache", "toolchain");
  mkdirSync(cache, { recursive: true });
  for (const stale of readdirSync(cache).sort().slice(0, -(RUNS_KEPT - 1))) rmSync(join(cache, stale), { recursive: true, force: true });
  const directory = join(cache, `${new Date().toISOString().replaceAll(/[:.]/g, "-")}-${process.pid}`);
  mkdirSync(directory);
  return directory;
}

type Results = {
  stages: Stage[];
  problems: Problem[];
  ran: Ran[];
  signal: NodeJS.Signals | null;
};

type Run = { request: CheckRequest; root: string; directory: string; cancel: Cancel; results: Results };

const nameOf = (check: Check, at: number, count: number): string => (count > 1 ? `${check.id}#${at + 1}` : check.id);

/** The package's `pretest`, a build as a rule, which its suite needs. False when the suite must not run. */
async function pretest(check: Check, { request, root, cancel, results }: Run): Promise<boolean> {
  const { scripts = {} } = readJson(root, join(check.scope, "package.json")) as Manifest;
  if (!Object.hasOwn(scripts, "pretest")) return true;
  const name = `pretest:${check.scope}`;
  const manager = packageManagerOf(root);
  const started = Date.now();
  const ended = await runChild({ command: manager, args: ["run", "pretest"], cwd: join(root, check.scope), env: { ...request.env, [INSIDE_CHECK]: "1" }, stdout: request.stdout }, cancel);
  const ms = Date.now() - started;
  results.signal ??= ended.signal;
  if (cancel.signal !== null) results.stages.push({ name, status: "cancelled", reason: "the run was ended by a signal", ms });
  else if (ended.error !== undefined) {
    results.problems.push({ code: "TOOL_MISSING", path: check.scope, message: `${manager} could not be started: ${ended.error}` });
    results.stages.push({ name, status: "infrastructure-error", reason: ended.error, ms });
  } else if (ended.code !== 0) results.stages.push({ name, status: "failed", reason: `${manager} run pretest ended with ${ended.signal ?? ended.code}`, ms });
  else results.stages.push({ name, status: "pass", ms });
  return ended.code === 0 && cancel.signal === null;
}

/** Every run of one check, each once. A run not started has no result, and the stage says why. */
async function suite(check: Check, files: FileIdentity[], ready: boolean, { request, root, directory, cancel, results }: Run): Promise<void> {
  const provider = request.providers.find(({ id }) => id === check.provider);
  const runs = provider?.runs(check, { root }) ?? [];
  for (const [at, start] of runs.entries()) {
    const name = nameOf(check, at, runs.length);
    if (!ready || cancel.signal !== null) {
      results.stages.push(cancel.signal === null ? { name, status: "incomplete", reason: "not run: its pretest did not pass" }
        : { name, status: "cancelled", reason: "not run: the run was ended by a signal" });
      results.ran.push({ status: "incomplete", signal: null, artifacts: [], files: { planned: files, started: [], completed: [], missing: files } });
      continue;
    }
    const evidence = join(directory, `${results.ran.length}`);
    mkdirSync(evidence);
    const started = Date.now();
    const ran = await start({ root, env: { ...request.env, [INSIDE_CHECK]: "1" }, stdout: request.stdout, cancel, directory: evidence, files });
    results.ran.push(ran);
    results.signal ??= ran.signal;
    results.stages.push({ name, status: ran.status, reason: ran.reason, ms: Date.now() - started });
    if (ran.problem) results.problems.push(ran.problem);
  }
}

const NO_TESTS: TestCounts = { passed: 0, failed: 0, skipped: 0, todo: 0 };

const sum = (ran: Ran[]): TestCounts => ran.reduce((total, { tests = NO_TESTS }) => ({
  passed: total.passed + tests.passed, failed: total.failed + tests.failed, skipped: total.skipped + tests.skipped, todo: total.todo + tests.todo,
}), NO_TESTS);

function filesOf(ran: Ran[]): NonNullable<VerificationDocument["files"]> {
  const all = (kind: keyof Ran["files"]): FileIdentity[] =>
    [...new Map(ran.flatMap(({ files }) => files[kind]).map((file) => [`${file.project ?? ""}\0${file.path}`, file])).values()];
  return { planned: all("planned"), started: all("started"), completed: all("completed"), missing: all("missing") };
}

/** A check with no file of its own because an earlier check lists them all is not run twice. */
const coveredElsewhere = (check: Check, files: FileIdentity[], { exclusions = [] }: VerificationDocument): boolean =>
  files.length === 0 && exclusions.some(({ path, reason }) => reason.startsWith("listed-by:") && path.startsWith(`${check.scope}/`));

/** The plan with the repository's config trusted, after each `pretest`; the suites it names are then run. */
async function runChecks(checks: Check[], run: Run): Promise<VerificationDocument> {
  const ready = new Map<Check, boolean>();
  for (const check of checks) ready.set(check, run.cancel.signal === null && await pretest(check, run));
  const planned = plan({ ...run.request, trustConfig: [...ready.values()].every(Boolean) });
  if (planned.status !== "pass") return planned;
  for (const check of checks) {
    const files = planned.selected?.find(({ check: id }) => id === check.id)?.files?.map(({ path }) => ({ path })) ?? [];
    if (coveredElsewhere(check, files, planned)) run.results.stages.push({ name: check.id, status: "skipped", reason: "another check runs its files" });
    else await suite(check, files, ready.get(check) === true, run);
  }
  return planned;
}

/** The static plan and the tools first: what is refused there runs nothing of the repository. */
function refusal(request: CheckRequest): VerificationDocument | undefined {
  if (request.env[INSIDE_CHECK]) {
    const answer = plan({ ...request, trustConfig: false });
    const problem: Problem = { code: "SCRIPT_CALLS_ITSELF", message: "\"toolchain check\" was started inside its own run: give the script the test runner alone" };
    return { ...answer, status: "refused", problems: [...answer.problems, problem] };
  }
  const planned = plan({ ...request, trustConfig: false });
  if (planned.status !== "pass") return planned;
  const examined = doctor(request);
  return examined.status === "pass" ? undefined : { ...planned, status: examined.status, problems: examined.problems };
}

export async function check(request: CheckRequest): Promise<Checked> {
  const started = Date.now();
  const results: Results = { stages: [], problems: [], ran: [], signal: null };
  const cancel: Cancel = { signal: null };
  const stop = forwardSignals(cancel);
  let answer = refusal(request);
  try {
    if (answer === undefined) {
      const root = realpathSync(resolve(request.root));
      const run: Run = { request: { ...request, root }, root, directory: evidenceDirectory(root), cancel, results };
      answer = await runChecks(plan({ ...run.request, trustConfig: false }).checks ?? [], run);
    }
  } finally {
    stop();
  }
  const signal = cancel.signal ?? results.signal;
  // An answer that is not `pass` is why nothing, or not all, ran: it stands beside whatever stages there were.
  const held: { status: Status; reason?: string }[] = answer.status === "pass" ? results.stages : [...results.stages, { status: answer.status }];
  const document: VerificationDocument = {
    ...answer,
    kind: "result",
    status: signal && answer.status === "pass" ? combineStatus([...held, { status: "cancelled" }]) : combineStatus(held),
    problems: [...answer.problems, ...results.problems],
    stages: results.stages,
    resources: { wallMs: Date.now() - started },
    files: filesOf(results.ran),
    tests: sum(results.ran),
    signal,
    artifacts: results.ran.flatMap(({ artifacts }) => artifacts),
  };
  return { document: redact(document, request.env), signal };
}
