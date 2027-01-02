/**
 * WHAT ONE RSTEST RUN RECORDS OF ITSELF (HEY-683): the verdict reporter writes it where `TOOLCHAIN_RUN_RECORD` says, and `toolchain check` reads
 * it. Paths are absolute here. A run that leaves no record was never seen to pass.
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { FileIdentity, TestCounts } from "./document.ts";

export const RUN_RECORD_VARIABLE = "TOOLCHAIN_RUN_RECORD";

export type RunRecord = {
  /** The files the bundler had before the first worker started; it can hold more than rstest selected. */
  planned: FileIdentity[];
  started: FileIdentity[];
  completed: FileIdentity[];
  missing: FileIdentity[];
  /** Files whose worker died, which is no failure of a test. */
  interrupted: FileIdentity[];
  tests: TestCounts;
  /** Whether a test, a file or an unhandled error failed for a reason other than a dead worker. */
  assertionFailed: boolean;
  signal: string | null;
};

const taken = new WeakMap<object, string>();

/**
 * The record this run is to write, taken OUT of `env`: the workers, and any rstest a test starts, must not write over the run's own record.
 * A later call with the same `env` gets the same answer, for a config that builds more than one reporter.
 */
export function takeRunRecord(env: Record<string, string | undefined>): string | undefined {
  const path = env[RUN_RECORD_VARIABLE];
  if (path) taken.set(env, path);
  delete env[RUN_RECORD_VARIABLE];
  return taken.get(env);
}

/** Written whole or not at all, so that a run killed while writing leaves no half of a record. */
export function writeRunRecord(path: string, record: RunRecord): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(`${path}.part`, JSON.stringify(record));
  renameSync(`${path}.part`, path);
}

/** Null when there is no record, or none that can be read. */
export function readRunRecord(path: string): RunRecord | null {
  try {
    return JSON.parse(readFileSync(path, "utf8")) as RunRecord;
  } catch {
    return null;
  }
}
