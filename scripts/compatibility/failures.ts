/**
 * WHAT MUST BE RED FROM THE INSTALLED PACKAGE (HEY-682): an empty run, and the two ways a run once read as passed without a result (the
 * pull requests 106 and 109: a run ended before a file had its result, and a worker a signal ended). Each must say so and name the file.
 */
import assert from "node:assert/strict";
import { runRstest } from "./consumer.ts";
import type { Sandbox } from "./sandbox.ts";

/** The test ends the run (its parent) or its own worker, and then never settles. */
const ends = (pid: string): string => `import { execFileSync } from "node:child_process";
import { test } from "node:test";
// \`kill\` and not \`process.kill\`: rstest refuses a test that signals its own worker with that.
test("ends", () => { execFileSync("kill", ["-TERM", String(${pid})]); return new Promise(() => { setInterval(() => {}, 1_000); }); });
`;

type Failing = { name: string; files: Record<string, string>; verdict: RegExp };

const FAILING: Failing[] = [
  { name: "empty-run", files: {}, verdict: /^VERDICT REFUSED: 0 tests run/ },
  { name: "ended-run", files: { "hangs.test.mjs": ends("process.ppid") }, verdict: /^VERDICT fail: 1 of 1 file has no result: hangs\.test\.mjs, ended by SIGTERM/ },
  { name: "killed-worker", files: { "killed.test.mjs": ends("process.pid") }, verdict: /^VERDICT fail: .*killed\.test\.mjs.*ended by SIGTERM/ },
];

export function runExpectedFailures(sandbox: Sandbox, consumer: string): string {
  for (const { name, files, verdict } of FAILING) {
    const run = runRstest(sandbox, consumer, { name, files });
    assert.notEqual(run.status, 0, `${name}: the run exited 0:\n${run.output}`);
    assert.match(run.verdict, verdict, `${name}:\n${run.output}`);
  }
  return `expected failures: ${FAILING.map(({ name }) => name).join(", ")} each red, naming its file`;
}
