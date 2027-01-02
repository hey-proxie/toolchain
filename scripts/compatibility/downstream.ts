/**
 * THE OPT-IN RUN ON REAL CONSUMERS (HEY-682). It never runs in this repository's CI.
 *
 *   tsx scripts/compatibility/downstream.ts --matrix docs/consumers/revisions.json [--only <repository>]... [--checkouts <dir>] [--out <dir>]
 *
 * `--matrix` pins each consumer's commit; `downstream.json` beside it says, for each, how it installs, which of its commands run, and the
 * differences that are expected, named before the run. Every child has a cleared environment and no token; installs run no scripts. The consumer's
 * own commands DO run, so run this only on repositories you trust. It exits 1 when a result is `candidate-regression`.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { assertCandidateLoaded, copyAt, fetchSource, installCopy, installedCopies, versionAt, type Copy, type Install, type Pinned } from "./copies.ts";
import { classify, failedTests, needsCandidate, renderReport, type Difference, type Outcome, type Report, type Result, type Row } from "./results.ts";
import { createSandbox, type Sandbox } from "./sandbox.ts";
import { packCandidate, type Tarball } from "./tarball.ts";
import { MISSING, USED_PROBE, usedImports } from "./used-imports.ts";

const PACKAGE_DIR = fileURLToPath(new URL("../../", import.meta.url));

export type Check = {
  id: string;
  run: string[];
  cwd?: string;
  env?: Record<string, string>;
  /** The candidate's stdout must be today's. */
  same?: boolean;
  /** The folder, from the copy's root, where the command's test runs leave their records. */
  records?: string;
  minutes?: number;
  difference?: Difference;
};

export type Consumer = {
  install: Install;
  /** A command of this consumer reads the git history, so the whole of it is fetched and not the pinned commit alone. */
  history?: boolean;
  /** The name the consumer imports the package by. */
  imports: string;
  checks: Check[];
  notRun?: { id: string; result: Extract<Result, "platform-dependent" | "not run" | "skipped">; reason: string }[];
};

export type Downstream = { consumers: Record<string, Consumer> };

type Matrix = { name: string; commit: string | null }[];

const CHILD_ENV = { COREPACK_ENABLE_DOWNLOAD_PROMPT: "0" };

const USED_ID = "used exports";

const isTracked = /\.(?:[cm]?ts|[cm]?js)$/;

const lastLines = (text: string): string => text.trim().split("\n").slice(-6).join(" / ").slice(-600);

const readRecords = (dir: string): object[] =>
  existsSync(dir) ? readdirSync(dir).filter((file) => file.endsWith(".json")).map((file) => JSON.parse(readFileSync(join(dir, file), "utf8")) as object) : [];

/** A run that should leave records and left none proves nothing, whatever its status. */
function recorded(ran: { ok: boolean; output: string }, records: object[] | undefined): { ok: boolean; output: string } {
  if (records === undefined || records.length > 0 || !ran.ok) return ran;
  return { ok: false, output: `${ran.output}\nno run record was written, so no test can be counted` };
}

/** What the import probe printed, as names that failed and a count that passed. */
function probed(stdout: string): Pick<Outcome, "failed" | "passed"> {
  const failed = stdout.split("\n").filter((line) => line.startsWith(MISSING)).map((line) => line.slice(MISSING.length));
  return { failed, passed: Number(/^present (\d+) of/m.exec(stdout)?.[1] ?? 0) };
}

/** One command in one copy. `{prefix}` is the copy's temporary install, and paths inside the copy are written the same for both. */
function runCheck(sandbox: Sandbox, copy: Copy, check: Check): Outcome {
  const records = check.records === undefined ? undefined : join(copy.root, check.records);
  if (records !== undefined) rmSync(records, { recursive: true, force: true });
  const [command, ...args] = check.run.map((part) => part.replaceAll("{prefix}", copy.prefix));
  const ran = sandbox.attempt(command, args, { cwd: join(copy.root, check.cwd ?? "."), env: { ...CHILD_ENV, ...check.env }, timeout: (check.minutes ?? 5) * 60_000 });
  const unplaced = (text: string): string => text.replaceAll(copy.root, "<copy>").replaceAll(copy.prefix, "<toolchain>");
  const found = records === undefined ? undefined : readRecords(records);
  const { ok, output } = recorded({ ok: ran.status === 0, output: unplaced(ran.output) }, found);
  const counted = check.id === USED_ID ? probed(ran.stdout) : failedTests(found ?? []);
  return { ok, stdout: unplaced(ran.stdout), output, ...counted };
}

/** The probe for the names the consumer's own sources import, from a folder where the package is installed. */
function usedCheck(sandbox: Sandbox, copy: Copy, { install, imports }: Consumer): Check {
  const files = sandbox.run("git", ["ls-files", "-z"], { cwd: copy.root }).split("\0").filter((file) => isTracked.test(file) && existsSync(join(copy.root, file)));
  const wanted = usedImports(files.map((file) => readFileSync(join(copy.root, file), "utf8")), imports);
  const from = install === "npm-temporary" ? copy.prefix : join(copy.root, copy.manifests[0]);
  // The probe is never a file in the tree, which a consumer's own ratchet would count, and never an argument, which an export may read on import.
  return { id: USED_ID, cwd: relative(copy.root, from), run: ["node", "--input-type=module", "-e", USED_PROBE], env: { USED_IMPORTS: JSON.stringify(wanted) } };
}

type Sides = { today: Copy; candidate: Copy | null; used: { today: Check; candidate: Check | null } };

const EXPLAINED: Result[] = ["migration-difference", "harness-difference"];

type Compared = { check: Check; baseline: Outcome; candidate: Outcome | null; installed: boolean; result: Result; found: string[] };

/** What a person reads beside the result: how many tests ran, why it is explained, what is red today and what only with the candidate. */
function detailOf({ check, baseline, candidate, installed, result, found }: Compared): string {
  const parts: string[] = [];
  if (baseline.passed > 0) parts.push(`${baseline.passed} passed today, ${candidate?.passed ?? "not run"} with the candidate`);
  if (candidate === null) parts.push(`the candidate was not run: ${installed ? "nothing names what failed today" : "it did not install"}`);
  if (EXPLAINED.includes(result)) parts.push(check.difference?.reason ?? "");
  if (!baseline.ok) parts.push(`red today: ${baseline.failed.slice(0, 3).join(", ") || lastLines(baseline.output)}`);
  if (check.id === USED_ID) parts.push(lastLines(baseline.stdout.split("\n").filter((line) => line.startsWith("present ")).join("")));
  if (found.length > 0) parts.push(`only with the candidate: ${found.slice(0, 5).join(", ")} (${found.length}); ${lastLines(candidate?.output ?? "")}`);
  return parts.join("; ");
}

/** The rows of a consumer whose copy of today could not be made: what stopped it, and every check it was to have. */
function stopped(consumer: Consumer, first: Row): Row[] {
  const unrun = consumer.checks.map(({ id }): Row => ({ check: id, result: "not run", detail: `${first.check} failed first` }));
  return [first, ...unrun, ...notRunRows(consumer)];
}

const notRunRows = ({ notRun = [] }: Consumer): Row[] => notRun.map(({ id, result, reason }) => ({ check: id, result, detail: reason }));

function compare(sandbox: Sandbox, sides: Sides, check: Check): Row {
  const probe = check.id === USED_ID;
  const baseline = runCheck(sandbox, sides.today, probe ? sides.used.today : check);
  const other = probe ? sides.used.candidate : check;
  const runnable = sides.candidate !== null && other !== null;
  const candidate = runnable && needsCandidate(baseline) ? runCheck(sandbox, sides.candidate as Copy, other) : null;
  if (probe && baseline.passed === 0 && baseline.ok) return { check: check.id, result: "skipped", detail: "its sources import nothing from the package" };
  if (!runnable && baseline.ok) return { check: check.id, result: "not run", detail: "the candidate did not install" };
  const { result, found } = classify(check, baseline, candidate);
  return { check: check.id, result, detail: detailOf({ check, baseline, candidate, installed: sides.candidate !== null, result, found }) };
}

type Run = { sandbox: Sandbox; tarball: Tarball; supplied: string | undefined };

const message = (cause: unknown): string => lastLines(cause instanceof Error ? cause.message : String(cause));

/** The candidate's copy, installed and proved to have the candidate, or the row that says why it has not. */
function candidateCopy({ sandbox, tarball }: Run, source: string, pinned: Pinned, consumer: Consumer): { copy: Copy | null; rows: Row[] } {
  try {
    const copy = copyAt(sandbox, source, { ...pinned, side: "candidate", imports: consumer.imports });
    const command = installCopy(sandbox, copy, { ...consumer, tarball });
    const loaded = assertCandidateLoaded(copy, { ...consumer, tarball });
    return { copy, rows: [{ check: "install", result: "pass", detail: command.replaceAll(sandbox.root, "<sandbox>") }, { check: "candidate loaded", result: "pass", detail: loaded }] };
  } catch (cause) {
    return { copy: null, rows: [{ check: "install", result: "candidate-regression", detail: message(cause) }] };
  }
}

export function runConsumer(run: Run, pinned: Pinned, consumer: Consumer): Report {
  const { sandbox } = run;
  const report: Report = { repository: pinned.name, commit: pinned.commit, today: "-", supplied: false, rows: [] };
  let source: string;
  try {
    source = fetchSource(sandbox, pinned, { supplied: run.supplied, history: consumer.history === true });
    report.supplied = run.supplied !== undefined && source.startsWith(run.supplied);
  } catch (cause) {
    return { ...report, rows: stopped(consumer, { check: "fetch", result: "inaccessible", detail: message(cause) }) };
  }
  let today: Copy;
  try {
    today = copyAt(sandbox, source, { ...pinned, side: "today", imports: consumer.imports });
    installCopy(sandbox, today, { install: consumer.install, imports: consumer.imports });
    report.today = [...new Set(installedCopies(today, consumer).map(({ dir }) => versionAt(dir)))].join(", ");
  } catch (cause) {
    return { ...report, rows: stopped(consumer, { check: "install", result: "baseline-failure", detail: message(cause) }) };
  }
  const { copy, rows } = candidateCopy(run, source, pinned, consumer);
  const used = { today: usedCheck(sandbox, today, consumer), candidate: copy === null ? null : usedCheck(sandbox, copy, consumer) };
  const checked = [used.today, ...consumer.checks].map((check) => compare(sandbox, { today, candidate: copy, used }, check));
  return { ...report, rows: [...rows, ...checked, ...notRunRows(consumer)] };
}

const OPTIONS = { matrix: { type: "string" }, only: { type: "string", multiple: true }, checkouts: { type: "string" }, out: { type: "string" } } as const;

const readJson = <T>(file: string): T => JSON.parse(readFileSync(file, "utf8")) as T;

/** The consumers to run, in the order `downstream.json` lists them: its first is the canary. */
export function chosen(downstream: Downstream, matrix: Matrix, only: string[] | undefined): { pinned: Pinned; consumer: Consumer }[] {
  const names = Object.keys(downstream.consumers);
  const unknown = (only ?? []).filter((name) => !names.some((known) => known === name || known.endsWith(`/${name}`)));
  if (unknown.length > 0) throw new Error(`downstream.json has no consumer ${unknown.join(", ")}`);
  return names
    .filter((name) => only === undefined || only.some((one) => name === one || name.endsWith(`/${one}`)))
    .map((name) => {
      const commit = matrix.find((entry) => entry.name === name)?.commit;
      if (!commit) throw new Error(`the matrix pins no commit for ${name}`);
      return { pinned: { name, commit }, consumer: downstream.consumers[name] };
    });
}

export function main(argv: string[]): number {
  const { values } = parseArgs({ args: argv, options: OPTIONS });
  if (!values.matrix) throw new Error("give --matrix <revisions.json>");
  const downstream = readJson<Downstream>(join(dirname(values.matrix), "downstream.json"));
  const consumers = chosen(downstream, readJson<Matrix>(values.matrix), values.only);
  const sandbox = createSandbox();
  try {
    const tarball = packCandidate(sandbox, PACKAGE_DIR);
    const run = { sandbox, tarball, supplied: values.checkouts === undefined ? undefined : resolve(values.checkouts) };
    const reports = consumers.map(({ pinned, consumer }) => {
      console.log(`running ${pinned.name} at ${pinned.commit}`);
      const report = runConsumer(run, pinned, consumer);
      console.log(renderReport([report]));
      if (values.out !== undefined) {
        mkdirSync(values.out, { recursive: true });
        writeFileSync(join(values.out, `${pinned.name.split("/")[1]}.json`), `${JSON.stringify(report, null, 2)}\n`);
      }
      return report;
    });
    return reports.some((report) => report.rows.some((row) => row.result === "candidate-regression")) ? 1 : 0;
  } finally {
    sandbox.remove();
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) process.exitCode = main(process.argv.slice(2));
