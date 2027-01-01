/**
 * HEY-234: a real rstest run, over a fixture in a temporary directory, of a test that awaits a promise nobody settles. With the shared
 * config's finite limit the run ends red by itself and names the test; a control that settles ends green.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const PACKAGE_ROOT = resolve(import.meta.dirname, "..");
const BUILT_CONFIG = pathToFileURL(join(PACKAGE_ROOT, "dist", "rstest-config.mjs")).href;
const RSTEST = join(PACKAGE_ROOT, "node_modules", ".bin", "rstest");

/** Run the fixture's one test and return the spawn result. `body` is the test's function body. */
function runFixture(body: string) {
  const dir = mkdtempSync(join(tmpdir(), "rstest-timeout-"));
  try {
    writeFileSync(join(dir, "rstest.config.mjs"), [
      `import { defineToolchainConfig } from ${JSON.stringify(BUILT_CONFIG)};`,
      `export default defineToolchainConfig({ root: ${JSON.stringify(dir)}, include: ["*.test.mjs"], testTimeout: 500 });`,
      "",
    ].join("\n"));
    writeFileSync(join(dir, "case.test.mjs"), `import { test } from "node:test";\ntest("the case under test", async () => { ${body} });\n`);
    const env: NodeJS.ProcessEnv = { ...process.env, A11Y_RSTEST_RECORD_DIR: dir };
    for (const name of ["RSTEST_WORKER_ID", "A11Y_RSTEST_SUMMARY_FILE", "CI"]) delete env[name];
    return spawnSync(RSTEST, ["run"], { cwd: dir, encoding: "utf8", env, timeout: 60_000 });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("a test that awaits a promise nobody settles ends the run red, by itself, naming the test and the timeout", () => {
  const run = runFixture("await new Promise(() => {});");
  const output = `${run.stdout}\n${run.stderr}`;
  assert.equal(run.signal, null, `ended by itself, not killed by the 60 s guard: ${output}`);
  assert.notEqual(run.status, 0, output);
  assert.match(output, /the case under test/);
  assert.match(output, /timed out in 500 ?ms/i);
});

test("CONTROL: the same fixture with a test that settles ends green", () => {
  const run = runFixture("await Promise.resolve();");
  assert.equal(run.status, 0, `${run.stdout}\n${run.stderr}`);
});
