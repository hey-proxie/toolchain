/**
 * WHAT EACH RSTEST RUN RECORDS OF ITSELF (HEY-683): the verdict reporter appends it to the file `TOOLCHAIN_RUN_RECORD` names, and
 * `toolchain check` reads it. One JSON line says that a run began and one what it came to, since a `test` script can run rstest more than
 * once. Paths are absolute here. A run that leaves no record was never seen to pass.
 */
import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import type { FileIdentity, TestCounts } from "./document.ts";

export const RUN_RECORD_VARIABLE = "TOOLCHAIN_RUN_RECORD";

export type RunRecord = {
  /** The files the bundler had before the first worker started: rstest's selection, unless it was narrowed by what changed. */
  planned: FileIdentity[];
  started: FileIdentity[];
  completed: FileIdentity[];
  missing: FileIdentity[];
  /** Files that failed or have a failed test, a dead worker's included. */
  failed?: FileIdentity[];
  /** Files whose worker died, which is no failure of a test. */
  interrupted: FileIdentity[];
  tests: TestCounts;
  /** Whether a test, a file or an unhandled error failed for a reason other than a dead worker. */
  assertionFailed: boolean;
  signal: string | null;
};

/** Each file once: one file that two projects run is two. */
export const uniqueFiles = (files: FileIdentity[]): FileIdentity[] =>
  [...new Map(files.map((file) => [`${file.project ?? ""}\0${file.path}`, file])).values()];

const taken = new WeakMap<object, string>();

/**
 * The record this run is to write, taken OUT of `env`: the workers, and any rstest a test starts, must not write into the run's own record.
 * A later call with the same `env` gets the same answer, for a config that builds more than one reporter.
 */
export function takeRunRecord(env: Record<string, string | undefined>): string | undefined {
  const path = env[RUN_RECORD_VARIABLE];
  if (path) taken.set(env, path);
  delete env[RUN_RECORD_VARIABLE];
  return taken.get(env);
}

/** What is written as a run begins: the files it is to do, which a run that is killed has no other way to name. */
export type RunBegun = { planned: FileIdentity[] };

/** One line for the run `run`: that it began, or what it came to. */
export function appendRunRecord(path: string, run: string, line: RunBegun | RunRecord): void {
  mkdirSync(dirname(path), { recursive: true });
  appendFileSync(path, `${JSON.stringify({ run, ...line })}\n`);
}

const isEnd = (line: RunBegun | RunRecord): line is RunRecord => "tests" in line;

export type RunRecords = {
  records: RunRecord[];
  /** The files of the runs that began and have no record of their end. */
  unrecorded: FileIdentity[];
  /** Whether a run began and left no record of its end, or a line cannot be read. */
  unfinished: boolean;
};

export function readRunRecords(path: string): RunRecords {
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch {
    return { records: [], unrecorded: [], unfinished: false };
  }
  const runs = new Map<string, RunBegun | RunRecord>();
  let broken = false;
  for (const line of text.split("\n").filter(Boolean)) {
    try {
      const { run, ...read } = JSON.parse(line) as { run: string } & (RunBegun | RunRecord);
      runs.set(run, read);
    } catch {
      broken = true;
    }
  }
  const records = [...runs.values()].filter(isEnd);
  const unrecorded = [...runs.values()].filter((line) => !isEnd(line)).flatMap(({ planned }) => planned);
  return { records, unrecorded, unfinished: broken || records.length < runs.size };
}
