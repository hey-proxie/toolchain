/** The record of a run and the reading of a script's calls (HEY-683). */
import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { createVerdictReporter, type RunEnd } from "../verdict-reporter.ts";
import { appendRunRecord, readRunRecords, takeRunRecord, uniqueFiles } from "./run-record.ts";
import { expandedCommands, rstestCallsOf } from "./scripts.ts";
import { writeRepository } from "./test-repository.ts";

function recorded(run: RunEnd, started: string[] = []): ReturnType<typeof readRunRecords>["records"][number] {
  const record = join(writeRepository({}), "record.json");
  const reporter = createVerdictReporter({ record, root: "/repo", write: () => {}, proc: {} });
  started.forEach((testPath) => reporter.onTestFileStart({ testPath }));
  reporter.onTestRunEnd(run);
  return readRunRecords(record).records[0];
}

const passed = { status: "pass", testPath: "/repo/a.test.ts" };

test("a file reported twice is completed once", () => {
  const record = recorded({ results: [passed, passed], testResults: [passed] });
  assert.deepEqual(record.completed, [{ path: "/repo/a.test.ts" }]);
});

test("a file that started and has no result is missing", () => {
  const record = recorded({ results: [passed], testResults: [passed] }, ["/repo/a.test.ts", "/repo/b.test.ts"]);
  assert.deepEqual(record.missing, [{ path: "/repo/b.test.ts" }]);
});

test("a file whose worker died is interrupted and no assertion failure; an unhandled error is one", () => {
  const died = { status: "fail", testPath: "/repo/a.test.ts", errors: [{ message: "Worker exited unexpectedly (code=1, signal=null)" }] };
  const record = recorded({ results: [died], testResults: [] });
  // As rstest 0.12.6 reports a test whose worker was SIGKILLed: the error is on the test, and the file has none.
  const killed = { ...passed, status: "fail", errors: [{ message: "Worker killed by SIGKILL even when running alone after 3 attempts (likely out of memory)" }] };
  assert.equal(recorded({ results: [{ ...passed, status: "fail", errors: [] }], testResults: [killed] }).assertionFailed, false);
  assert.deepEqual([record.interrupted, record.assertionFailed], [[{ path: "/repo/a.test.ts" }], false]);
  assert.equal(recorded({ results: [died], testResults: [], unhandledErrors: [new Error("x")] }).assertionFailed, true);
});

test("one file that two projects run is two files", () => {
  const both = [{ path: "a" }, { path: "a", project: "web" }];
  assert.deepEqual(uniqueFiles([...both, ...both]), both);
});

test("the record's variable is taken out of the environment, and asked for again gives the same file", () => {
  const env: Record<string, string | undefined> = { TOOLCHAIN_RUN_RECORD: "/tmp/record.json" };
  assert.equal(takeRunRecord(env), "/tmp/record.json");
  assert.deepEqual(env, {});
  assert.equal(takeRunRecord(env), "/tmp/record.json");
});

test("a run that began and has no record, and a line cut short, are unfinished", () => {
  const path = join(writeRepository({}), "record.jsonl");
  const record = recorded({ results: [passed], testResults: [passed] });
  appendRunRecord(path, "1", { planned: [] });
  appendRunRecord(path, "1", record);
  assert.deepEqual([readRunRecords(path).records.length, readRunRecords(path).unfinished], [1, false]);
  appendRunRecord(path, "2", { planned: [{ path: "/repo/c.test.ts" }] });
  assert.deepEqual([readRunRecords(path).unfinished, readRunRecords(path).unrecorded], [true, [{ path: "/repo/c.test.ts" }]]);
  assert.equal(readRunRecords(writeRepository({ "cut.jsonl": '{"run":' }) + "/cut.jsonl").unfinished, true);
});

test("a script's calls of rstest are read through the scripts it runs", () => {
  const calls = (scripts: Record<string, string>) => rstestCallsOf(expandedCommands("test", scripts));
  assert.deepEqual(calls({ test: "npm run unit", unit: "A=1 rstest run a" }), { runs: true, watches: false, narrows: undefined });
  assert.deepEqual([calls({ test: "rstest list" }).runs, calls({ test: "npm run test" }).runs], [false, false]);
  assert.deepEqual([calls({ test: "rstest --watch" }).watches, calls({ test: "rstest --watch=false" }).watches], [true, false]);
  for (const flag of ["--changed", "--related x", "--onlyFailures", "-f", "--shard=1/2", "-t name", "--testNamePattern=name"]) {
    assert.ok(calls({ test: `rstest run ${flag}` }).narrows, flag);
  }
});
