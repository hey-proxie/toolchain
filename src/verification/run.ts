/**
 * `toolchain check` (HEY-683): refuse what cannot be verified, run each check's `pretest` and then its suite ONCE, and answer with one result.
 * NEVER GREEN BY ACCIDENT: the status is the worst of the stages', and a stage that did not run has none.
 */
import { existsSync, mkdirSync, readdirSync, realpathSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { forwardSignals, runChild, type Cancel } from "./child.ts";
import { discover, doctor, listedFor, plan, type PlanRequest } from "./commands.ts";
import type { Check, FileIdentity, Problem, Selection, Stage, TestCounts, VerificationDocument } from "./document.ts";
import type { Answers, Provider, Ran } from "./provider.ts";
import { redact } from "./redact.ts";
import { asksOf, choose, nothingToRun, seenBy, unchosen, type Choice, type Listed } from "./selection.ts";
import { uniqueFiles } from "./run-record.ts";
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
  ran: { check: string; ran: Ran }[];
  signal: NodeJS.Signals | null;
};

type Run = { request: CheckRequest; root: string; directory: string; cancel: Cancel; results: Results; choice?: Choice };

/** The `pretest` of one package, a build as a rule, which its suite needs. False when the suite must not run. */
async function pretest(scope: string, { request, root, cancel, results }: Run): Promise<boolean> {
  const manifest = join(scope, "package.json");
  const { scripts = {} } = existsSync(join(root, manifest)) ? readJson(root, manifest) as Manifest : {};
  if (!Object.hasOwn(scripts, "pretest")) return true;
  const name = `pretest:${scope}`;
  const manager = packageManagerOf(root);
  const started = Date.now();
  const ended = await runChild({ command: manager, args: ["run", "pretest"], tree: true, cwd: join(root, scope), env: { ...request.env, [INSIDE_CHECK]: "1" }, stdout: request.stdout }, cancel);
  const ms = Date.now() - started;
  results.signal ??= ended.signal;
  if (cancel.signal !== null) results.stages.push({ name, status: "cancelled", reason: "the run was ended by a signal", ms });
  else if (ended.error !== undefined) {
    results.problems.push({ code: "TOOL_MISSING", path: scope, message: `${manager} could not be started: ${ended.error}` });
    results.stages.push({ name, status: "infrastructure-error", reason: ended.error, ms });
  } else if (ended.code !== 0) results.stages.push({ name, status: "failed", reason: `${manager} run pretest ended with ${ended.signal ?? ended.code}`, ms });
  else results.stages.push({ name, status: "pass", ms });
  return ended.code === 0 && cancel.signal === null;
}

/** The suite of one check, once. A suite not started has no result, and its stage says why. */
async function suite(check: Check, ready: boolean, { request, root, directory, cancel, results, choice }: Run): Promise<void> {
  if (!ready || cancel.signal !== null) {
    results.stages.push(cancel.signal === null ? { name: check.id, status: "incomplete", reason: "not run: a pretest did not pass" }
      : { name: check.id, status: "cancelled", reason: "not run: the run was ended by a signal" });
    return;
  }
  const files = choice?.only.get(check.id);
  if (files?.length === 0) {
    results.stages.push({ name: check.id, status: "skipped", reason: "no-test-selected" });
    return;
  }
  const evidence = join(directory, `${results.ran.length}`);
  mkdirSync(evidence);
  const provider = request.providers.find(({ id }) => id === check.provider) as Provider;
  const started = Date.now();
  const ran = await provider.run(check, { root, env: { ...request.env, [INSIDE_CHECK]: "1" }, stdout: request.stdout, cancel, directory: evidence, files });
  results.ran.push({ check: check.id, ran });
  results.signal ??= ran.signal;
  results.stages.push({ name: check.id, status: ran.status, reason: ran.reason, ms: Date.now() - started });
  if (ran.problem) results.problems.push(ran.problem);
}

/**
 * What `--changed` chooses, from the repository as it is once its `pretest` scripts have built what they build. rstest is asked ahead, so that a
 * signal meanwhile is acted on, and the choice is then made from its answers.
 */
async function choiceFor(checks: Check[], { request, root, cancel }: Run): Promise<Choice> {
  const found = discover({ ...request, root });
  const seen = seenBy({ root, env: request.env, base: request.base, settings: found.settings, files: found.files });
  const asks = asksOf(seen, checks);
  const answers = new Map<string, Answers>();
  const listed: Listed[] = [];
  for (const check of checks) {
    const { selector } = request.providers.find(({ id }) => id === check.provider) as Provider;
    const answered = await selector?.ahead(check, { root, env: request.env }, asks, cancel);
    if (answered === undefined) {
      listed.push(...listedFor([check], request, root, { trusted: true, reason: "fallback-full-run" }));
      continue;
    }
    answers.set(check.id, answered);
    listed.push({ of: check, check: check.id, files: filesOrUnknown(answered), reason: "fallback-full-run" });
  }
  return choose(seen, listed, request.providers.map((provider) => answering(provider, answers)), found.packages);
}

function filesOrUnknown(answers: Answers): Listed["files"] {
  try {
    return answers.all().map((path) => ({ path, reason: "fallback-full-run" }));
  } catch {
    return null;
  }
}

/** The provider with what it was already asked in place of asking. */
function answering(provider: Provider, answers: Map<string, Answers>): Provider {
  const { selector } = provider;
  if (selector === undefined) return provider;
  const of = ({ id }: Check): Answers => answers.get(id) as Answers;
  return { ...provider, selector: { ...selector, related: (check, _, path) => of(check).related(path), changed: (check) => of(check).changed() } };
}

/** The choice that runs nothing, where that is known before any code of the repository has run. */
function nothingChosen(checks: Check[], { request, root }: Run): Choice | undefined {
  if (request.mode !== "changed") return undefined;
  const found = discover({ ...request, root });
  if (found.settings.mode !== "on") return undefined;
  const seen = seenBy({ root, env: request.env, base: request.base, settings: found.settings, files: found.files });
  if (nothingToRun(seen) === undefined) return undefined;
  const unasked = checks.map((check) => ({ of: check, check: check.id, files: [], reason: "changed-selection" }));
  return choose(seen, unasked, request.providers, found.packages);
}

/** Each `pretest`, the root's first even where the root has no check of its own, and then each check's suite. */
async function runChecks(checks: Check[], run: Run): Promise<void> {
  run.choice = nothingChosen(checks, run);
  if (run.choice?.skip !== undefined) {
    run.results.stages.push(...checks.map(({ id }): Stage => ({ name: id, status: "skipped", reason: run.choice?.skip })));
    return;
  }
  const passed = new Map<string, boolean>();
  for (const scope of new Set([".", ...checks.map((check) => check.scope)])) passed.set(scope, run.cancel.signal === null && await pretest(scope, run));
  if (run.request.mode === "changed" && run.cancel.signal === null) run.choice = await choiceFor(checks, run);
  for (const check of checks) await suite(check, passed.get(".") === true && passed.get(check.scope) === true, run);
}

const NO_TESTS: TestCounts = { passed: 0, failed: 0, skipped: 0, todo: 0 };

const sum = (ran: Ran[]): TestCounts => ran.reduce((total, { tests = NO_TESTS }) => ({
  passed: total.passed + tests.passed, failed: total.failed + tests.failed, skipped: total.skipped + tests.skipped, todo: total.todo + tests.todo,
}), NO_TESTS);

function filesOf(ran: Ran[]): NonNullable<VerificationDocument["files"]> {
  const all = (kind: keyof Ran["files"]): FileIdentity[] => uniqueFiles(ran.flatMap(({ files }) => files[kind]));
  return { planned: all("planned"), started: all("started"), completed: all("completed"), missing: all("missing") };
}

/** What each check was to run, as its own run recorded it; a check that did not run keeps the plan's answer. */
const selectedBy = (ran: Results["ran"], planned: Selection[] = []): Selection[] => planned.map((selection) => {
  const of = ran.find(({ check }) => check === selection.check);
  if (of === undefined) return selection;
  const why = new Map(selection.files?.map(({ path, reason }) => [path, reason]));
  return { ...selection, files: of.ran.files.planned.map(({ path }) => ({ path, reason: why.get(path) ?? selection.reason })) };
});

/** The choice's part of the result: what was chosen, and in shadow mode the failed files it would have left out. */
function reportOf(planned: VerificationDocument, { results, choice = unchosen([]) }: Pick<Run, "results" | "choice">): Partial<VerificationDocument> {
  if (choice.selection === undefined) return { selected: selectedBy(results.ran, planned.selected) };
  const { selection } = choice;
  const leftOut = results.ran.flatMap(({ check, ran }) => {
    const would = selection.wouldSelect.find((one) => one.check === check)?.files;
    return would ? (ran.failed ?? []).filter((path) => !would.some((file) => file.path === path)) : [];
  });
  // Not said at all where a run did not name its failed files: an empty list would read as "nothing missed".
  const missed = results.ran.every(({ ran }) => ran.failed !== undefined) ? [...new Set(leftOut)].sort() : undefined;
  return {
    selected: selectedBy(results.ran, choice.selected),
    exclusions: [...planned.exclusions ?? [], ...choice.ignored],
    fallbackReasons: choice.fallbackReasons,
    selection: selection.mode === "shadow" ? { ...selection, missed } : selection,
    // Only where nothing ran at all: beside a `pretest` that ran, the result is no `skipped` one and has no reason to give.
    ...(choice.skip !== undefined && results.stages.every(({ status }) => status === "skipped") ? { reason: choice.skip } : {}),
  };
}

/** The static plan and the tools first: what is refused there runs nothing of the repository. */
function examine(request: CheckRequest): VerificationDocument {
  const planned = plan({ ...request, trustConfig: false });
  if (request.env[INSIDE_CHECK]) {
    const problem: Problem = { code: "SCRIPT_CALLS_ITSELF", message: "\"toolchain check\" was started inside its own run: give the script the test runner alone" };
    return { ...planned, status: "refused", problems: [...planned.problems, problem] };
  }
  if (planned.status !== "pass") return planned;
  const examined = doctor(request);
  return examined.status === "pass" ? planned : { ...planned, status: examined.status, problems: examined.problems };
}

export async function check(request: CheckRequest): Promise<Checked> {
  const started = Date.now();
  const results: Results = { stages: [], problems: [], ran: [], signal: null };
  const cancel: Cancel = { signal: null };
  const stop = forwardSignals(cancel);
  const answer = examine(request);
  let run: Run | undefined;
  try {
    if (answer.status === "pass") {
      const root = realpathSync(resolve(request.root));
      run = { request, root, directory: evidenceDirectory(root), cancel, results };
      await runChecks(answer.checks ?? [], run);
    }
  } catch (cause) {
    // A cache that cannot be written, say: still one document, and never a pass.
    const message = cause instanceof Error ? cause.message : String(cause);
    results.problems.push({ code: "UNREADABLE_REPOSITORY", message });
    results.stages.push({ name: "check", status: "infrastructure-error", reason: message });
  } finally {
    stop();
  }
  const signal = cancel.signal ?? results.signal;
  // An answer that is not `pass` is why nothing ran.
  const held: { status: Status; reason?: string }[] = answer.status === "pass" ? results.stages : [{ status: answer.status }];
  const ran = results.ran.map((one) => one.ran);
  const document: VerificationDocument = {
    ...answer,
    kind: "result",
    status: combineStatus(held),
    ...reportOf(answer, { results, choice: run?.choice }),
    problems: [...answer.problems, ...results.problems],
    stages: results.stages,
    resources: { wallMs: Date.now() - started },
    files: filesOf(ran),
    tests: sum(ran),
    signal,
    artifacts: ran.flatMap(({ artifacts }) => artifacts),
  };
  return { document: redact(document, request.env), signal };
}
