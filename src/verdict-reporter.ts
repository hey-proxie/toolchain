/**
 * #2541: THE LAST LINE OF AN AGENT SESSION'S RSTEST REPORT, NAMING WHAT RAN AND REFUSING ZERO.
 *
 * rstest's markdown report over a run that matched no test says `"status": "pass"` with `"tests": 0`, exactly as it says
 * it over a run of five thousand (measured 2026-09-25, rstest 0.11.12). `assert-glob-not-empty.mjs` refuses an empty
 * glob before the runner starts, but the direct form every Acceptance and every hand run uses,
 * `npx rstest run --config scripts/rstest/rstest.config.mjs --include <file>`, never goes through it. A session that
 * reads "pass" over zero tests writes "the mutant survived" (#2165), so the line lives in the report itself.
 *
 * "RAN" IS PASSED PLUS FAILED. A skipped or todo test executed nothing, so a run of nothing but skips is refused too,
 * and says how many it skipped. The verdict is DERIVED FROM THE RESULTS rstest hands every reporter, never parsed out of
 * another reporter's text, so it does not depend on which console report precedes it.
 *
 * A FILE WITH NO RESULT IS RED, AND NAMED (HEY-577). A run sent SIGTERM calls this reporter with only the files that finished,
 * so a hung test file read as a pass. The missing files are those that started and have no result and, in a run a signal ended,
 * those the bundler had (`createPlannedFiles`, all of them before the first worker starts) with no result. A run that ends on its
 * own has a result for every file rstest selected, and the bundler's list can hold more than it selected (`--changed`,
 * `--related`, `--onlyFailures`), so it is not read then.
 *
 * A FILE WHOSE WORKER AN ENDING SIGNAL KILLED HAS NO RESULT (HEY-620). A signal to everything a run started can end a worker before
 * the run acts on its own, and rstest then records the file as failed, with the signal only in the error's message. That file is
 * named as missing, and that error is not counted as a test's failure. SIGKILL and an exit with a code stay failures.
 *
 * THE EXIT CODE is changed in two cases: a run with a missing file, or one a signal ended, never exits 0, and nor does a run with a
 * result whose status this file does not know. Otherwise it is rstest's: a run with no test file already exits 1, and whether a run
 * of only skips should is not this file's decision.
 * A run killed outright (SIGKILL) calls no reporter, so it prints no line at all: its reader takes that as red.
 *
 * BOTH VOCABULARIES ARE READ (HEY-709). rstest 1.x renamed `pass`, `fail` and `skip` to `passed`, `failed` and `skipped`, and a
 * reporter that knew only the old words read every run as one of zero tests. A status in neither is red and named, so that the next
 * rename cannot pass as an empty run.
 *
 * THE RECORD (HEY-683). When `TOOLCHAIN_RUN_RECORD` names a file, what this reporter knows of the run is also written there
 * (`verification/run-record.ts`), for `toolchain check`. The line and the exit code are the same with or without it.
 */
import { constants } from "node:os";
import { relative } from "node:path";
import { DEFAULT_PROJECT, environmentOf, type PlannedFiles } from "./planned-files.ts";
import type { FileIdentity } from "./verification/document.ts";
import { appendRunRecord, takeRunRecord, type RunRecord } from "./verification/run-record.ts";

/** The variable that gives an agent session rstest's full markdown report again. Named in the verdict line it trims for. */
export const FULL_REPORT_FLAG = "A11Y_RSTEST_FULL_REPORT";

const plural = (count: number, noun: string): string => `${count} ${noun}${count === 1 ? "" : "s"}`;

export type Outcome = { status: string; errors?: { message?: string }[] };
/** A test file, known by its project and its path: two projects may run one file. */
export type TestFile = { project?: string; testPath?: string };
/** rstest's `onTestRunEnd` arguments, reduced to what the verdict reads. */
export type RunEnd = { results: (Outcome & TestFile)[]; testResults: (Outcome & TestFile)[]; unhandledErrors?: unknown[] };
/** How a run stopped short: the files with no result, as they are to be named, and the signal that ended it. */
export type Unfinished = { missing?: string[]; signal?: string };

/** Every status rstest gives, 0.12's and 1.x's, as the word this package uses for it. */
const STATUS_WORDS = new Map([
  ["pass", "pass"], ["fail", "fail"], ["skip", "skip"], ["todo", "todo"],
  ["passed", "pass"], ["failed", "fail"], ["skipped", "skip"],
]);

/** A status in this package's words; one that is not known stays as rstest gave it. */
export const readStatus = (status: string): string => STATUS_WORDS.get(status) ?? status;

/** The status of each file and test of a run that is in neither vocabulary. */
const unknownStatuses = ({ results, testResults }: RunEnd): string[] =>
  [...results, ...testResults].map(({ status }) => status).filter((status) => !STATUS_WORDS.has(status));

/** The part of the line that names them; false when there is none. */
function unknownPart(unknown: string[]): string | false {
  const named = [...new Set(unknown)].sort().join(", ");
  return unknown.length > 0 && `${plural(unknown.length, "result")} with a status this reporter does not know: ${named}`;
}

/** How many tests have a status, named in this package's words. */
const countOf = (tests: Outcome[]) => (status: string): number => tests.filter((test) => readStatus(test.status) === status).length;

/** The most missing files one line names; a whole suite ended early could otherwise print hundreds of paths. */
const NAMED_FILES_CAP = 20;

function namesOf(missing: string[]): string {
  const more = missing.length - NAMED_FILES_CAP;
  return `${missing.slice(0, NAMED_FILES_CAP).join(", ")}${more > 0 ? ` and ${more} more` : ""}`;
}

/** The line of a run with a file that has no result: how many, which, and whatever else is known of the run. */
function missingLine(missing: string[], finished: number,
  { failed, ran, unloaded, errors, unknown, signal }:
  { failed: number; ran: number; unloaded: string | false; errors: string | false; unknown: string | false; signal?: string }): string {
  const also = [failed > 0 && `${failed} of ${plural(ran, "test")} failed`, unloaded, errors, unknown, signal && `ended by ${signal}`];
  const total = plural(finished + missing.length, "file");
  const have = missing.length === 1 ? "has" : "have";
  return `VERDICT fail: ${missing.length} of ${total} ${have} no result: ${[namesOf(missing), ...also.filter(Boolean)].join(", ")}`;
}

/** One line, starting `VERDICT`, without the hint. */
export function verdictLine({ results, testResults, unhandledErrors = [], missing = [], signal }: RunEnd & Unfinished): string {
  const count = countOf(testResults);
  const failed = count("fail");
  const ran = failed + count("pass");
  const failedFiles = results.filter((file) => readStatus(file.status) === "fail").length;
  const unknown = unknownPart(unknownStatuses({ results, testResults }));
  const skipped = count("skip") + count("todo");
  const files = plural(results.length, "file");
  const errors = unhandledErrors.length > 0 && plural(unhandledErrors.length, "unhandled error");
  // A file that fails with no failing test in it (it would not load) is the one a count of tests cannot show.
  const unloaded = failed === 0 && failedFiles > 0 && `${plural(failedFiles, "file")} failed`;
  if (missing.length > 0) return missingLine(missing, results.length, { failed, ran, unloaded, errors, unknown, signal });
  if (signal) return `VERDICT fail: the run was ended by ${signal}`;
  if (failed > 0 || failedFiles > 0 || unhandledErrors.length > 0 || unknown) {
    const also = [unloaded, errors, unknown].filter(Boolean);
    return `VERDICT fail: ${failed} of ${plural(ran, "test")} failed in ${files}${also.map((part) => `, ${part}`).join("")}`;
  }
  if (ran === 0) return `VERDICT REFUSED: 0 tests run${skipped > 0 ? ` (${skipped} skipped)` : ""}`;
  return `VERDICT pass: ${plural(ran, "test")} in ${files}${skipped > 0 ? ` (${skipped} skipped)` : ""}`;
}

const keyOf = (environment: string, path: string): string => `${environment}\0${path}`;

/** The signals rstest ends a run on. It sets the exit code to 128 plus the number before it calls the reporters. */
const ENDING_SIGNALS = ["SIGINT", "SIGTERM", "SIGTSTP"] as const;

const signalOf = (exitCode: unknown): string | undefined =>
  ENDING_SIGNALS.find((signal) => exitCode === 128 + constants.signals[signal]);

/** How rstest words a worker that a signal killed, in the error it puts on the file it ran or on the test that was running. */
const SIGNALLED_WORKER = /^Worker (?:exited unexpectedly|exited before start ack) \(code=null, signal=(\w+)\)/;

/** The ending signal that killed the worker, when this file or test result is only rstest's record of that. */
function workerSignalOf({ errors = [] }: Outcome): string | undefined {
  const signals = errors.map(({ message }) => message?.match(SIGNALLED_WORKER)?.[1]);
  return ENDING_SIGNALS.find((signal) => signals.includes(signal));
}

const identityOf = ({ project = DEFAULT_PROJECT, testPath = "" }: TestFile): [string, string] => [environmentOf(project), testPath];

/** Take out of a run what a signal to a worker left in it: its file has no result, and that error is no test's failure. */
function withoutCutOff(run: RunEnd): { kept: RunEnd; cutOff: [string, string][]; workerSignal?: string } {
  const ended = [...run.results, ...run.testResults].filter((outcome) => workerSignalOf(outcome));
  const cutOff = ended.map(identityOf);
  const cutKeys = new Set(cutOff.map((identity) => keyOf(...identity)));
  const results = run.results.filter((file) => !cutKeys.has(keyOf(...identityOf(file))));
  const testResults = run.testResults.filter((test) => !workerSignalOf(test));
  return { kept: { ...run, results, testResults }, cutOff, workerSignal: ended.map(workerSignalOf)[0] };
}

/** The files of `expected` with no result, and their names from `root`; a path two projects run carries its project's name. */
function missingFiles(expected: [string, string][], results: TestFile[], root: string): { names: string[]; files: [string, string][] } {
  const done = new Set(results.map((file) => keyOf(...identityOf(file))));
  const all = new Map(expected.map((identity) => [keyOf(...identity), identity]));
  const shared = (path: string): boolean => [...all.values()].filter(([, other]) => other === path).length > 1;
  const files = [...all].filter(([key]) => !done.has(key)).map(([, identity]) => identity);
  const names = files.map(([environment, path]) => `${relative(root, path)}${shared(path) ? ` (${environment})` : ""}`).sort();
  return { names, files };
}

/** Each file once, with its project's name where it is not rstest's default one. */
function identities(files: [string, string][]): FileIdentity[] {
  const once = new Map(files.map((identity) => [keyOf(...identity), identity]));
  return [...once.values()].map(([project, path]) => (project === DEFAULT_PROJECT ? { path } : { path, project }));
}

/** A worker that died of anything, a SIGKILL or an exit included. */
const DEAD_WORKER = /^Worker (?:exited unexpectedly|exited before start ack|killed by SIG\w+)/;

const diedWith = ({ errors = [] }: Outcome): boolean => errors.length > 0 && errors.every(({ message = "" }) => DEAD_WORKER.test(message));

type Seen = { run: RunEnd; cutOff: [string, string][]; started: [string, string][]; planned: [string, string][]; missing: [string, string][]; signal?: string };

/** The record of a run, from what is left of it once the files an ending signal cut off are taken out. */
function recordOf({ run, cutOff, started, planned, missing, signal }: Seen): RunRecord {
  const { results, testResults, unhandledErrors = [] } = run;
  const count = countOf(testResults);
  const died = [...results, ...testResults].filter(diedWith);
  const failed = [...results, ...testResults].filter((outcome) => readStatus(outcome.status) === "fail" && !diedWith(outcome));
  // A file is also marked failed when only a test of it died with its worker.
  const dead = new Set(died.map((outcome) => keyOf(...identityOf(outcome))));
  const failedForAnotherReason = failed.some((outcome) => (outcome.errors?.length ?? 0) > 0 || !dead.has(keyOf(...identityOf(outcome))));
  return {
    planned: identities(planned),
    started: identities(started),
    completed: identities(results.map(identityOf)),
    missing: identities(missing),
    failed: identities([...results, ...testResults].filter((outcome) => readStatus(outcome.status) === "fail").map(identityOf)),
    interrupted: identities([...cutOff, ...died.map(identityOf)]),
    tests: { passed: count("pass"), failed: count("fail"), skipped: count("skip"), todo: count("todo") },
    assertionFailed: unhandledErrors.length > 0 || unknownStatuses(run).length > 0 || failedForAnotherReason,
    signal: signal ?? null,
  };
}

export type VerdictReporterOptions = {
  /** Appended to the line, for a report that was trimmed. */
  hint?: string;
  write?: (text: string) => void;
  /** The files the run is to do. Without it only the files that started can be missing. */
  planned?: Pick<PlannedFiles, "list">;
  /** What the missing files are named from. */
  root?: string;
  /** Print only when a file is missing, a signal ended the run or a status is not known: for a run that is no agent's. */
  quietWhenComplete?: boolean;
  /** Where the exit code is read and set. */
  proc?: { exitCode?: number | string | null };
  /** The file the run's record goes to; by default the one `TOOLCHAIN_RUN_RECORD` names. */
  record?: string;
};

/**
 * A reporter that prints the verdict line and nothing else. It must be the LAST reporter in the list: rstest awaits
 * each reporter's `onTestRunEnd` in order, so the line lands after the report and after the json reporter's
 * "JSON report written to" line.
 */
export function createVerdictReporter(
  { hint, write = (text) => process.stdout.write(text), planned, root = process.cwd(), quietWhenComplete = false,
    proc = process, record = takeRunRecord(process.env) }: VerdictReporterOptions = {},
): { onTestFileStart: (file: TestFile) => void; onTestRunEnd: (run: RunEnd) => void } {
  const started: [string, string][] = [];
  const runId = String(process.pid);
  let begun = false;
  return {
    onTestFileStart({ project = DEFAULT_PROJECT, testPath }) {
      if (testPath) started.push([environmentOf(project), testPath]);
      // A run killed from here on leaves a beginning with no end, which another run of the same script cannot cover.
      if (record && !begun) appendRunRecord(record, runId, { planned: identities(planned?.list() ?? []) });
      begun = true;
    },
    onTestRunEnd(run) {
      const { kept, cutOff, workerSignal } = withoutCutOff(run);
      // The planned files are read for the run's own signal only: a run that finished can have left some of them out.
      const runSignal = signalOf(proc.exitCode);
      const expected = runSignal ? (planned?.list() ?? []) : [];
      const ran = started.splice(0);
      const { names: missing, files } = missingFiles([...expected, ...cutOff, ...ran], kept.results, root);
      const signal = runSignal ?? workerSignal;
      if (record) appendRunRecord(record, runId, recordOf({ run: kept, cutOff, started: ran, planned: planned?.list() ?? [], missing: files, signal }));
      const unfinished = missing.length > 0 || signal !== undefined;
      const red = unfinished || unknownStatuses(kept).length > 0;
      if (red && !proc.exitCode) proc.exitCode = 1;
      if (quietWhenComplete && !red) return;
      write(`${verdictLine({ ...kept, missing, signal })}${hint ? ` -- ${hint}` : ""}\n`);
    },
  };
}
