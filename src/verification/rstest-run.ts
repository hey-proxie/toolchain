/** Running one rstest check and reading what it did from its record (HEY-683). Nothing here reads what rstest printed. */
import { join, relative } from "node:path";
import { runChild } from "./child.ts";
import type { Check, FileIdentity, Problem } from "./document.ts";
import type { Ran, RunRequest } from "./provider.ts";
import { RUN_RECORD_VARIABLE, readRunRecord, type RunRecord } from "./run-record.ts";
import type { Invocation } from "./scripts.ts";
import type { Status } from "./status.ts";

export type Launch = Invocation & { bin: string };

type Verdict = { status: Status; reason?: string; problem?: Problem };

type Finished = { record: RunRecord; missing: FileIdentity[]; code: number | null; cancelled: boolean };

/** Worst first, as `STATUSES` is: the first that holds is the run's. */
function verdictOf(check: Check, { record, missing, code, cancelled }: Finished): Verdict {
  const { tests, assertionFailed, interrupted, signal } = record;
  // Named beside a failed test too, so that the reader does not take every red file for a wrong assertion.
  const problem: Problem | undefined = interrupted.length === 0 ? undefined : { code: "WORKER_INTERRUPTED", path: check.scope,
    message: `the worker of ${interrupted.length} test files died before they finished: run the check again where the host is not short of memory` };
  if (assertionFailed) return { status: "failed", problem };
  if (problem) return { status: "infrastructure-error", problem };
  if (cancelled || signal !== null) return { status: "cancelled", reason: "the run was ended by a signal" };
  if (missing.length > 0) return { status: "incomplete", reason: `${missing.length} test files have no result` };
  if (tests.passed + tests.failed === 0) return { status: "refused", reason: "0 tests run" };
  // Something outside the tests, a coverage threshold say.
  if (code !== 0) return { status: "failed", reason: `rstest exited ${code}` };
  return { status: "pass" };
}

function unrecorded(check: Check, how: string, cancelled: boolean): Verdict {
  const problem: Problem = { code: "RUN_LEFT_NO_RECORD", path: check.scope, message: `rstest ${how} and left no record of the run: it was killed, ` +
    "the host refused it (see stderr), or its config does not take its reporters from defineToolchainConfig of this version" };
  return { status: cancelled ? "cancelled" : "infrastructure-error", problem };
}

/** Start the suite of one call once, and say what came of it. */
export async function runRstest(check: Check, launch: Launch, { root, env, stdout, cancel, directory, files }: RunRequest): Promise<Ran> {
  const recordPath = join(directory, "run-record.json");
  const childEnv: Record<string, string | undefined> = { ...env, ...launch.env, [RUN_RECORD_VARIABLE]: recordPath };
  // Set when `check` itself runs inside a test: the run it starts is a run of its own.
  delete childEnv.RSTEST_WORKER_ID;
  const ended = await runChild({ command: process.execPath, args: [launch.bin, "run", ...launch.args], cwd: join(root, check.scope), env: childEnv, stdout }, cancel);
  const record = readRunRecord(recordPath);
  const signal = cancel.signal ?? ended.signal;
  const artifacts = record === null ? [] : [
    { kind: "run-record", path: relative(root, recordPath) },
    { kind: "rstest-report", path: relative(root, recordPath.replace(/\.json$/, ".rstest.json")) },
  ];
  if (record === null) {
    const how = ended.signal ? `was ended by ${ended.signal}` : ended.error ? `could not be started (${ended.error})` : `exited ${ended.code}`;
    const verdict = unrecorded(check, how, cancel.signal !== null);
    return { ...verdict, signal, artifacts, files: { planned: files, started: [], completed: [], missing: files } };
  }
  const local = (list: FileIdentity[]): FileIdentity[] => list.map((file) => ({ ...file, path: relative(root, file.path) }));
  const completed = local(record.completed);
  const done = new Set(completed.map(({ path }) => path));
  const recorded = local(record.missing);
  // A file rstest listed and that has no result is missing, whatever the run made of it.
  const named = new Set(recorded.map(({ path }) => path));
  const missing = [...recorded, ...files.filter(({ path }) => !done.has(path) && !named.has(path))];
  const listed = new Set(files.map(({ path }) => path));
  const planned = [...files, ...missing.filter(({ path }) => !listed.has(path))];
  return {
    ...verdictOf(check, { record, missing, code: ended.code, cancelled: cancel.signal !== null }),
    signal: signal ?? (record.signal as NodeJS.Signals | null),
    artifacts,
    files: { planned, started: local(record.started), completed, missing },
    tests: record.tests,
  };
}
