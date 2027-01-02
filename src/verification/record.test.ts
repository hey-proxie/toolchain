/** The record of a run and the reading of a script's calls (HEY-683). */
import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { createVerdictReporter, type RunEnd } from "../verdict-reporter.ts";
import { readRunRecord, takeRunRecord } from "./run-record.ts";
import { doesMoreThanRstest, runsOf } from "./scripts.ts";
import { writeRepository } from "./test-repository.ts";

function recorded(run: RunEnd, started: string[] = []): ReturnType<typeof readRunRecord> {
  const record = join(writeRepository({}), "record.json");
  const reporter = createVerdictReporter({ record, root: "/repo", write: () => {}, proc: {} });
  started.forEach((testPath) => reporter.onTestFileStart({ testPath }));
  reporter.onTestRunEnd(run);
  return readRunRecord(record);
}

const passed = { status: "pass", testPath: "/repo/a.test.ts" };

test("a file reported twice is completed once", () => {
  const record = recorded({ results: [passed, passed], testResults: [passed] });
  assert.deepEqual(record?.completed, [{ path: "/repo/a.test.ts" }]);
});

test("a file that started and has no result is missing", () => {
  const record = recorded({ results: [passed], testResults: [passed] }, ["/repo/a.test.ts", "/repo/b.test.ts"]);
  assert.deepEqual(record?.missing, [{ path: "/repo/b.test.ts" }]);
});

test("a file whose worker died is interrupted and no assertion failure; an unhandled error is one", () => {
  const died = { status: "fail", testPath: "/repo/a.test.ts", errors: [{ message: "Worker exited unexpectedly (code=1, signal=null)" }] };
  const record = recorded({ results: [died], testResults: [] });
  // As rstest 0.12.6 reports a test whose worker was SIGKILLed: the error is on the test, and the file has none.
  const killed = { ...passed, status: "fail", errors: [{ message: "Worker killed by SIGKILL even when running alone after 3 attempts (likely out of memory)" }] };
  assert.equal(recorded({ results: [{ ...passed, status: "fail", errors: [] }], testResults: [killed] })?.assertionFailed, false);
  assert.deepEqual([record?.interrupted, record?.assertionFailed], [[{ path: "/repo/a.test.ts" }], false]);
  assert.equal(recorded({ results: [died], testResults: [], unhandledErrors: [new Error("x")] })?.assertionFailed, true);
});

test("the record's variable is taken out of the environment, and asked for again gives the same file", () => {
  const env: Record<string, string | undefined> = { TOOLCHAIN_RUN_RECORD: "/tmp/record.json" };
  assert.equal(takeRunRecord(env), "/tmp/record.json");
  assert.deepEqual(env, {});
  assert.equal(takeRunRecord(env), "/tmp/record.json");
});

test("the calls of a script: variables and options kept, redirections and the verb dropped, what runs no test left out", () => {
  assert.deepEqual(runsOf("tsc && A=1 npx rstest run -c x.mjs --coverage > log 2>&1 && rstest list").runs, [{ env: { A: "1" }, args: ["-c", "x.mjs", "--coverage"] }]);
  assert.deepEqual([runsOf("rstest --watch").watches, runsOf("rstest --watch=false").watches, runsOf("rstest --shard=$SHARD").expands], [true, false, true]);
  assert.deepEqual([doesMoreThanRstest("rstest run 2>&1"), doesMoreThanRstest("rstest run && node --test")], [false, true]);
});
