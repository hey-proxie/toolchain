/**
 * HEY-577: a real rstest run through `defineToolchainConfig` of three files in a temporary directory, ended while one of them hangs. rstest
 * then hands its reporters only the files that finished, which read as a pass. Every wait is on what the run prints.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const PACKAGE_ROOT = resolve(import.meta.dirname, "..");
const BUILT_CONFIG = pathToFileURL(join(PACKAGE_ROOT, "dist", "rstest-config.mjs")).href;
const RSTEST = join(PACKAGE_ROOT, "node_modules", "@rstest", "core", "bin", "rstest.js");
const RUN_LIMIT_MS = 60_000;

const PASSING = `import { test } from "node:test";\ntest("settles", () => {});\n`;
/** The longest of the files, so that a run with one worker starts it first. */
const HANGING = `import { test } from "node:test";\n${"// padding\n".repeat(200)}test("hangs", () => new Promise(() => { setInterval(() => {}, 1_000); }));\n`;

type Fixture = {
  files: Record<string, string>;
  /** Written into the config, after `defineToolchainConfig`'s own keys. */
  overrides?: string;
  /** The options handed to `defineToolchainConfig`, besides `root`. */
  options?: string;
  args?: string[];
  agent?: boolean;
  /** Send `signal` to the run once its output matches every one of `when`. */
  end?: { signal: NodeJS.Signals; when: RegExp[] };
};

/** Run the fixture and resolve with its exit and everything it printed. */
async function runFixture({ files, overrides = "", options = `include: ["*.test.mjs"]`, args = [], agent = true, end }: Fixture) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "rstest-ended-")));
  for (const [name, body] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), body);
  }
  writeFileSync(join(dir, "rstest.config.mjs"), [
    `import { defineToolchainConfig } from ${JSON.stringify(BUILT_CONFIG)};`,
    `const shared = defineToolchainConfig({ root: ${JSON.stringify(dir)}, ${options} });`,
    // What the test waits on: a line as each file starts and as each has its result.
    `const progress = { onTestFileStart: (file) => process.stdout.write("START " + file.testPath + "\\n"),`,
    `  onTestFileResult: (file) => process.stdout.write("DONE " + file.testPath + "\\n") };`,
    `export default { ...shared, reporters: [progress, ...shared.reporters], ${overrides} };`,
    "",
  ].join("\n"));
  const env: NodeJS.ProcessEnv = { ...process.env, A11Y_RSTEST_RECORD_DIR: dir };
  for (const name of ["RSTEST_WORKER_ID", "A11Y_RSTEST_SUMMARY_FILE", "CI", "CLAUDECODE", "AI_AGENT", "RSTEST_NO_AGENT"]) delete env[name];
  if (agent) env.AI_AGENT = "toolchain-test";
  else env.RSTEST_NO_AGENT = "1";
  // Its own process group, so that a worker left behind by a killed run goes with it.
  const child = spawn(process.execPath, [RSTEST, "run", ...args], { cwd: dir, env, detached: true });
  let output = "";
  let signalled = false;
  const endOnce = (): void => {
    if (!end || signalled || !end.when.every((pattern) => pattern.test(output))) return;
    signalled = true;
    child.kill(end.signal);
  };
  for (const stream of [child.stdout, child.stderr]) {
    stream.on("data", (chunk: Buffer) => {
      output += chunk.toString();
      endOnce();
    });
  }
  const killGroup = (): void => {
    try {
      process.kill(-(child.pid as number), "SIGKILL");
    } catch {
      // The group has ended.
    }
  };
  const limit = setTimeout(killGroup, RUN_LIMIT_MS);
  try {
    const status = await new Promise<number | string | null>((done) => child.on("exit", (code, signal) => {
      killGroup();
      child.on("close", () => done(code ?? signal));
    }));
    return { status, output, verdict: output.split("\n").filter((line) => line.startsWith("VERDICT")).join("\n") };
  } finally {
    clearTimeout(limit);
    killGroup();
    rmSync(dir, { recursive: true, force: true });
  }
}

const THREE = { "a.test.mjs": PASSING, "b.test.mjs": PASSING, "c.test.mjs": HANGING };
const OTHER_TWO_DONE = [/DONE \S*a\.test\.mjs/, /DONE \S*b\.test\.mjs/];
const EXIT_SIGTERM = 143;

test("a run ended by SIGTERM with a file still hanging is red, names that file only, and exits 143", async () => {
  const run = await runFixture({ files: THREE, end: { signal: "SIGTERM", when: [...OTHER_TWO_DONE, /START \S*c\.test\.mjs/] } });
  assert.match(run.verdict, /^VERDICT fail: 1 of 3 files has no result: c\.test\.mjs, ended by SIGTERM( --.*)?$/, run.output);
  assert.equal(run.status, EXIT_SIGTERM, run.output);
});

test("CONTROL: the same three with none hanging pass", async () => {
  const run = await runFixture({ files: { ...THREE, "c.test.mjs": PASSING } });
  assert.match(run.verdict, /^VERDICT pass: 3 tests in 3 files( --.*)?$/, run.output);
  assert.equal(run.status, 0, run.output);
});

test("a run ended before its first result names every file, the queued ones too", async () => {
  const run = await runFixture({ files: { "a.test.mjs": HANGING, "b.test.mjs": PASSING, "c.test.mjs": PASSING },
    overrides: `pool: { ...shared.pool, maxWorkers: 1 }`, end: { signal: "SIGTERM", when: [/START \S*a\.test\.mjs/] } });
  assert.match(run.verdict, /^VERDICT fail: 3 of 3 files have no result: a\.test\.mjs, b\.test\.mjs, c\.test\.mjs, ended by SIGTERM/, run.output);
  assert.equal(run.status, EXIT_SIGTERM, run.output);
});

test("a run killed outright prints no verdict line and does not exit 0, which its reader takes as red", async () => {
  const run = await runFixture({ files: THREE, end: { signal: "SIGKILL", when: OTHER_TWO_DONE } });
  assert.equal(run.verdict, "", run.output);
  assert.equal(run.status, "SIGKILL", run.output);
});

test("a setup file and a global setup file are never named as test files with no result", async () => {
  const run = await runFixture({
    files: { ...THREE, "setup.mjs": "export {};\n", "global.mjs": "export default () => {};\n" },
    overrides: `setupFiles: ["./setup.mjs"], globalSetup: ["./global.mjs"]`,
    end: { signal: "SIGTERM", when: [...OTHER_TWO_DONE, /START \S*c\.test\.mjs/] },
  });
  assert.match(run.verdict, /^VERDICT fail: 1 of 3 files has no result: c\.test\.mjs, ended/, run.output);
});

test("a file whose tests --testNamePattern skips is not missing", async () => {
  const run = await runFixture({
    files: { "a.test.mjs": `import { test } from "node:test";\ntest("wanted", () => {});\n`, "b.test.mjs": PASSING, "c.test.mjs": PASSING },
    args: ["--testNamePattern", "wanted"],
  });
  assert.match(run.verdict, /^VERDICT pass: 1 test in 3 files \(2 skipped\)/, run.output);
  assert.equal(run.status, 0, run.output);
});

test("a run that is no agent's says nothing when complete", async () => {
  const run = await runFixture({ files: { ...THREE, "c.test.mjs": PASSING }, agent: false });
  assert.equal(run.verdict, "", run.output);
  assert.equal(run.status, 0, run.output);
});

test("a run that is no agent's prints the red line when it is ended", async () => {
  const run = await runFixture({ files: THREE, agent: false, end: { signal: "SIGTERM", when: [...OTHER_TWO_DONE, /START \S*c\.test\.mjs/] } });
  assert.equal(run.verdict, "VERDICT fail: 1 of 3 files has no result: c.test.mjs, ended by SIGTERM", run.output);
});

test("each project's own include says which of its entries are test files, and a queued file of either is named", async () => {
  const run = await runFixture({
    files: { "one/a.spec.mjs": HANGING, "two/b.check.mjs": PASSING, "setup.mjs": "export {};\n" },
    overrides: `projects: [`
      + `{ name: "first one", globals: true, include: ["one/*.spec.mjs"], setupFiles: ["./setup.mjs"], plugins: shared.plugins },`
      + `{ name: "second", globals: true, include: ["two/*.check.mjs"], plugins: shared.plugins }], pool: { ...shared.pool, maxWorkers: 1 }`,
    end: { signal: "SIGTERM", when: [/START \S*a\.spec\.mjs/] },
  });
  assert.match(run.verdict, /^VERDICT fail: 2 of 2 files have no result: one\/a\.spec\.mjs, two\/b\.check\.mjs, ended by SIGTERM/, run.output);
  assert.doesNotMatch(run.verdict, /setup\.mjs/, run.output);
});
