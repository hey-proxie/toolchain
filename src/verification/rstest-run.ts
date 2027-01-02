/** Running one rstest check and reading what it did from its records (HEY-683). Nothing here reads what rstest printed. */
import { readdirSync } from "node:fs";
import { constants } from "node:os";
import { delimiter, dirname, join, relative, resolve } from "node:path";
import { runChild, type Command } from "./child.ts";
import type { Check, FileIdentity, Problem, TestCounts } from "./document.ts";
import type { Ran, RunRequest } from "./provider.ts";
import { RUN_RECORD_VARIABLE, readRunRecords, uniqueFiles, type RunRecord, type RunRecords } from "./run-record.ts";
import type { Status } from "./status.ts";

/** What starts the check's suite: the package's own `test` script, or a plain call of rstest. */
export type Suite = { script: string } | { command: string; args: string[] };

type Verdict = { status: Status; reason?: string; problem?: Problem };

const union = (lists: FileIdentity[][]): FileIdentity[] => uniqueFiles(lists.flat());

/** The files one run had or was to do, and has no result for. */
function missingOf({ planned, completed, missing }: RunRecord): FileIdentity[] {
  const done = new Set(completed.map(({ path }) => path));
  return union([missing, planned.filter(({ path }) => !done.has(path))]);
}

type Total = RunRecord & { unfinished: boolean };

/** All the runs of one suite as one. */
function totalOf({ records, unrecorded, unfinished }: RunRecords): Total {
  const list = (kind: "planned" | "started" | "completed" | "interrupted"): FileIdentity[] => union(records.map((record) => record[kind]));
  const count = (kind: keyof TestCounts): number => records.reduce((sum, { tests }) => sum + tests[kind], 0);
  return {
    planned: union([list("planned"), unrecorded]),
    started: list("started"),
    completed: list("completed"),
    // Left out where a run's reporter is one that does not name them, so that no reader takes the list for the whole.
    failed: records.every(({ failed }) => failed !== undefined) ? union(records.map(({ failed = [] }) => failed)) : undefined,
    interrupted: list("interrupted"),
    missing: union([...records.map(missingOf), unrecorded]),
    tests: { passed: count("passed"), failed: count("failed"), skipped: count("skipped"), todo: count("todo") },
    assertionFailed: records.some(({ assertionFailed }) => assertionFailed),
    signal: records.find(({ signal }) => signal !== null)?.signal ?? null,
    unfinished,
  };
}

const unrecorded = (check: Check, how: string): Problem => ({ code: "RUN_LEFT_NO_RECORD", path: check.scope,
  message: `${how}, and a run of rstest left no record: it was killed or never started (see stderr), the host refused it, or its reporters are not ` +
    "the ones defineToolchainConfig of this version sets (a --reporter option replaces them)" });

/** Worst first, as `STATUSES` is: the first that holds is the suite's. */
type Outcome = { how: string; code: number | null; cancelled: boolean; narrowed: boolean };

function verdictOf(check: Check, total: Total, { how, code, cancelled, narrowed }: Outcome): Verdict {
  const { tests, assertionFailed, interrupted, signal, missing, unfinished } = total;
  // Named beside a failed test too, so that the reader does not take every red file for a wrong assertion.
  const dead: Problem | undefined = interrupted.length === 0 ? undefined : { code: "WORKER_INTERRUPTED", path: check.scope,
    message: `the worker of ${interrupted.length} test files died before they finished: run the check again where the host is not short of memory` };
  if (assertionFailed) return { status: "failed", problem: dead };
  if (dead) return { status: "infrastructure-error", problem: dead };
  if (unfinished) return { status: cancelled ? "cancelled" : "infrastructure-error", problem: unrecorded(check, how) };
  if (cancelled || signal !== null) return { status: "cancelled", reason: "the run was ended by a signal" };
  if (missing.length > 0) return { status: "incomplete", reason: `${missing.length} test files have no result` };
  // A whole suite that runs no test proves nothing; a choice of files that are all skipped is what the whole suite skips too.
  if (tests.passed + tests.failed === 0) {
    return narrowed && code === 0 && tests.skipped + tests.todo > 0 ? { status: "skipped", reason: "every chosen test is skipped" } : { status: "refused", reason: "0 tests run" };
  }
  // Something outside the tests: a coverage threshold, or another step of the script.
  if (code !== 0) return { status: "failed", reason: how };
  return { status: "pass" };
}

/** `PATH` as a package manager sets it for a script: every `node_modules/.bin` from the package up, and this node. */
function scriptPath(from: string, path = ""): string {
  const bins: string[] = [];
  for (let directory = resolve(from); ; directory = dirname(directory)) {
    bins.push(join(directory, "node_modules", ".bin"));
    if (dirname(directory) === directory) break;
  }
  return [...bins, dirname(process.execPath), path].join(delimiter);
}

const signalNamed = (code: number | null): NodeJS.Signals | null =>
  (Object.entries(constants.signals).find(([, number]) => code === 128 + number)?.[0] as NodeJS.Signals | undefined) ?? null;

const quoted = (word: string): string => `'${word.replaceAll("'", "'\\''")}'`;

/** The suite given only `files`, each from the package it runs in; rstest takes them as filters of its own list. */
function narrowedTo(suite: Suite, files: string[]): Suite {
  return "script" in suite ? { script: [suite.script, ...files.map(quoted)].join(" ") } : { ...suite, args: [...suite.args, ...files] };
}

/** A file that was asked for and has no result is missing, whatever the run had planned. */
function withAsked(total: Total, asked: FileIdentity[]): Total {
  const done = new Set(total.completed.map(({ path }) => path));
  const known = new Set(total.planned.map(({ path }) => path));
  return {
    ...total,
    planned: union([total.planned, asked.filter(({ path }) => !known.has(path))]),
    missing: union([total.missing, asked.filter(({ path }) => !done.has(path))]),
  };
}

/** Start the suite once, and say what came of it. */
export async function runRstest(check: Check, suite: Suite, { root, env, stdout, cancel, directory, files }: RunRequest): Promise<Ran> {
  const recordPath = join(directory, "run-record.jsonl");
  const cwd = join(root, check.scope);
  const childEnv: Record<string, string | undefined> = { ...env, PATH: scriptPath(cwd, env.PATH), [RUN_RECORD_VARIABLE]: recordPath };
  // Set when `check` itself runs inside a test: the run it starts is a run of its own.
  delete childEnv.RSTEST_WORKER_ID;
  const chosen = files === undefined ? suite : narrowedTo(suite, files.map((path) => relative(cwd, join(root, path))));
  const command: Command = { ...chosen, cwd, env: childEnv, stdout };
  const ended = await runChild(command, cancel);
  const records = readRunRecords(recordPath);
  const recorded = totalOf({ ...records, unfinished: records.unfinished || records.records.length === 0 });
  // The paths a record holds are absolute.
  const total = withAsked(recorded, (files ?? []).map((path) => ({ path: join(root, path) })));
  const signal = cancel.signal ?? ended.signal ?? signalNamed(ended.code) ?? (total.signal as NodeJS.Signals | null);
  const how = ended.error ? `the suite could not be started (${ended.error})` : `the suite ended with ${ended.signal ?? `exit ${ended.code}`}`;
  const local = (list: FileIdentity[]): FileIdentity[] => list.map((file) => ({ ...file, path: relative(root, file.path) }));
  const missing = local(total.missing);
  return {
    ...verdictOf(check, total, { how, code: ended.code, cancelled: cancel.signal !== null, narrowed: files !== undefined }),
    signal,
    artifacts: readdirSync(directory).sort().map((name) => ({ kind: name.includes(".rstest-") ? "rstest-report" : "run-record", path: relative(root, join(directory, name)) })),
    files: { planned: union([local(total.planned), missing]), started: local(total.started), completed: local(total.completed), missing },
    tests: total.tests,
    failed: total.failed && local(total.failed).map(({ path }) => path),
  };
}
