/**
 * HEY-577: a real rstest run through `defineToolchainConfig` of three files in a temporary directory, ended while one of them hangs. rstest
 * then hands its reporters only the files that finished, which read as a pass. Every wait is on what the run prints.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { sandboxGitEnv } from "./lib/git-env.ts";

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
  /** Commit the files in a git repository of their own before the run, then write `dirty` over them. */
  commit?: boolean;
  dirty?: Record<string, string>;
  /** Run this many times and resolve with the last. */
  runs?: number;
  /** The signals to send, in order. */
  end?: Kill | Kill[];
};

/** Send `signal` once the run's output matches every one of `when`: to the run, or to the worker that printed `WORKER <pid>`. */
type Kill = { signal: NodeJS.Signals; when: RegExp[]; to?: "worker" };

function writeFiles(dir: string, files: Record<string, string>): void {
  for (const [name, body] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), body);
  }
}

function commitAll(dir: string): void {
  const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.invalid", ...args],
    { cwd: dir, env: sandboxGitEnv(), stdio: "ignore" });
  git("init", "-q");
  git("add", "-A");
  git("commit", "-qm", "fixture", "--no-gpg-sign");
}

/** Run the fixture and resolve with its exit and everything it printed. */
async function runFixture({ files, overrides = "", options = `include: ["*.test.mjs"]`, args = [], agent = true, end, commit, dirty = {},
  runs = 1 }: Fixture) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "rstest-ended-")));
  writeFiles(dir, files);
  writeFileSync(join(dir, "rstest.config.mjs"), [
    `import { defineToolchainConfig } from ${JSON.stringify(BUILT_CONFIG)};`,
    `const shared = defineToolchainConfig({ root: ${JSON.stringify(dir)}, ${options} });`,
    // What the test waits on: a line as each file starts and as each has its result.
    `const progress = { onTestFileStart: (file) => process.stdout.write("START " + file.testPath + "\\n"),`,
    `  onTestFileResult: (file) => process.stdout.write("DONE " + file.testPath + "\\n") };`,
    // One worker for each of three files, whatever the host's cores: with one, the hanging file starts first and the others never do.
    `const three = { ...shared, pool: { ...shared.pool, maxWorkers: 3 } };`,
    `export default { ...three, reporters: [progress, ...shared.reporters], ${overrides} };`,
    "",
  ].join("\n"));
  const env: NodeJS.ProcessEnv = { ...sandboxGitEnv(), A11Y_RSTEST_RECORD_DIR: dir };
  for (const name of ["RSTEST_WORKER_ID", "A11Y_RSTEST_SUMMARY_FILE", "CI", "CLAUDECODE", "AI_AGENT", "RSTEST_NO_AGENT"]) delete env[name];
  if (agent) env.AI_AGENT = "toolchain-test";
  else env.RSTEST_NO_AGENT = "1";
  if (commit) commitAll(dir);
  writeFiles(dir, dirty);
  try {
    for (let run = 1; run < runs; run += 1) await runOnce(dir, args, env, undefined);
    return await runOnce(dir, args, env, end);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

async function runOnce(dir: string, args: string[], env: NodeJS.ProcessEnv, end: Fixture["end"]) {
  // Its own process group, so that a worker left behind by a killed run goes with it.
  const child = spawn(process.execPath, [RSTEST, "run", ...args], { cwd: dir, env, detached: true });
  let output = "";
  const pending = [end ?? []].flat();
  const endInTurn = (): void => {
    while (pending[0]?.when.every((pattern) => pattern.test(output))) {
      const { signal, to } = pending.shift() as Kill;
      if (to === "worker") process.kill(Number(/WORKER (\d+)/.exec(output)?.[1]), signal);
      else child.kill(signal);
    }
  };
  for (const stream of [child.stdout, child.stderr]) {
    stream.on("data", (chunk: Buffer) => {
      output += chunk.toString();
      endInTurn();
    });
  }
  const killGroup = (): void => {
    try {
      process.kill(-(child.pid as number), "SIGKILL");
    } catch {
      // The group has ended.
    }
  };
  let overran = false;
  const limit = setTimeout(() => {
    overran = true;
    killGroup();
  }, RUN_LIMIT_MS);
  try {
    const status = await new Promise<number | string | null>((done) => child.on("exit", (code, signal) => {
      killGroup();
      child.on("close", () => done(code ?? signal));
    }));
    assert.ok(!overran, `the run did not end within ${RUN_LIMIT_MS} ms: ${output}`);
    assert.equal(pending.length, 0, `the run ended before it could be sent every signal: ${output}`);
    return { status, output, verdict: output.split("\n").filter((line) => line.startsWith("VERDICT")).join("\n") };
  } finally {
    clearTimeout(limit);
    killGroup();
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

const IMPORTING = (source: string) => `import { test } from "node:test";\nimport "./${source}";\ntest("settles", () => {});\n`;
const project = (name: string) => `{ name: "${name}", globals: true, include: ["${name}/*.test.mjs"], plugins: shared.plugins }`;

/** `before` commits the fixture, so that `--changed` selects from what `dirty` holds. */
const CHANGED = {
  "p/x.mjs": "export {};\n", "p/a.test.mjs": IMPORTING("x.mjs"), "q/y.mjs": "export {};\n", "q/b.test.mjs": IMPORTING("y.mjs"), ".gitignore": "*.json\n",
};

test("--changed that reaches no test file is not a run with missing files", async () => {
  const run = await runFixture({ files: CHANGED, options: `include: ["*/*.test.mjs"]`, args: ["--changed"], commit: true });
  assert.match(run.verdict, /^VERDICT REFUSED: 0 tests run/, run.output);
  assert.equal(run.status, 0, run.output);
});

test("--changed with projects does not name the files of a project it reaches nothing in, ended or not", async () => {
  const fixture: Fixture = { files: CHANGED, overrides: `projects: [${project("p")}, ${project("q")}]`, args: ["--changed"], commit: true,
    dirty: { "p/x.mjs": "export const x = 2;\n" } };
  const complete = await runFixture(fixture);
  assert.match(complete.verdict, /^VERDICT pass: 1 test in 1 file/, complete.output);
  assert.equal(complete.status, 0, complete.output);
  const ended = await runFixture({ ...fixture, dirty: { "p/x.mjs": "export const x = 2;\n", "p/a.test.mjs": HANGING },
    end: { signal: "SIGTERM", when: [/START \S*a\.test\.mjs/] } });
  assert.match(ended.verdict, /^VERDICT fail: 1 of 1 file has no result: p\/a\.test\.mjs, ended by SIGTERM/, ended.output);
});

test("--onlyFailures, which leaves bundled files out, is not a run with missing files", async () => {
  const run = await runFixture({
    files: { "a.test.mjs": PASSING, "b.test.mjs": `import { test } from "node:test";\nimport { existsSync, writeFileSync } from "node:fs";\n`
      + `test("fails once", () => { if (!existsSync("ran")) { writeFileSync("ran", ""); throw new Error("first"); } });\n` },
    args: ["--onlyFailures"], runs: 2,
  });
  assert.match(run.output, /1 deselected/, run.output);
  assert.match(run.verdict, /^VERDICT pass: 1 test in 1 file/, run.output);
  assert.equal(run.status, 0, run.output);
});

test("a setup file that the include matches is not named", async () => {
  const run = await runFixture({
    files: { "test/a.mjs": HANGING, "test/setup.mjs": "export {};\n" }, options: `include: ["test/*.mjs"]`,
    overrides: `setupFiles: ["./test/setup.mjs"], exclude: ["test/setup.mjs"]`, end: { signal: "SIGTERM", when: [/START \S*a\.mjs/] },
  });
  assert.match(run.verdict, /^VERDICT fail: 1 of 1 file has no result: test\/a\.mjs, ended by SIGTERM/, run.output);
});

test("a project in a config file of its own has its queued files named by the root's verdict", async () => {
  const own = (name: string) => `import { defineToolchainConfig } from ${JSON.stringify(BUILT_CONFIG)};\n`
    + `export default { ...defineToolchainConfig({ root: import.meta.dirname, include: ["*.test.mjs"] }), name: "${name}" };\n`;
  const run = await runFixture({
    files: { "p/rstest.config.mjs": own("p"), "p/a.test.mjs": HANGING, "q/rstest.config.mjs": own("q"), "q/b.test.mjs": PASSING },
    overrides: `projects: ["./p", "./q"], pool: { ...shared.pool, maxWorkers: 1 }`, end: { signal: "SIGTERM", when: [/START \S*a\.test\.mjs/] },
  });
  assert.match(run.verdict, /^VERDICT fail: 2 of 2 files have no result: p\/a\.test\.mjs, q\/b\.test\.mjs, ended by SIGTERM/, run.output);
});

// HEY-620: a signal sent to everything a run started can end the hung file's worker first. rstest then has a result for the file.
const SAYS_ITS_WORKER = `console.log("WORKER " + process.pid);\n`;
const HANGS_AND_SAYS_ITS_WORKER = `import { test } from "node:test";\ntest("hangs", () => new Promise(() => { ${SAYS_ITS_WORKER}setInterval(() => {}, 1_000); }));\n`;
const HANGS_AS_IT_LOADS = `${SAYS_ITS_WORKER}setInterval(() => {}, 1_000);\nawait new Promise(() => {});\n`;
/** Prints what a worker logs, which the agent's report does not. */
const LOGS = `{ onUserConsoleLog: (log) => { process.stdout.write(log.content + "\\n"); } }`;
const SAYS_WORKER_LOGS = `reporters: [${LOGS}, progress, ...shared.reporters]`;
/** Holds the run open on the hung file's result until the run has been signalled, and half a second more, so that the signal cannot come after it has finished. */
const HOLD = `{ onTestFileResult: (file) => file.testPath.endsWith("c.test.mjs") ? new Promise((done) => {`
  + ` const limit = setTimeout(done, 30_000); process.once("SIGTERM", () => setTimeout(() => { clearTimeout(limit); done(); }, 500)); }) : undefined }`;
const HOLDS_ON_HUNG_RESULT = `reporters: [${LOGS}, progress, ${HOLD}, ...shared.reporters]`;
const WORKER_FIRST: Kill = { signal: "SIGTERM", to: "worker", when: [/WORKER \d+/] };
const NAMES_THE_CUT_OFF_FILE = /^VERDICT fail: 1 of 3 files has no result: c\.test\.mjs, ended by SIGTERM( --.*)?$/;

test("a file whose worker died of SIGTERM before the run had it is named, not counted as failed", async () => {
  const run = await runFixture({ files: { ...THREE, "c.test.mjs": HANGS_AND_SAYS_ITS_WORKER }, overrides: HOLDS_ON_HUNG_RESULT,
    end: [{ ...WORKER_FIRST, when: [...OTHER_TWO_DONE, /WORKER \d+/] }, { signal: "SIGTERM", when: [/DONE \S*c\.test\.mjs/] }] });
  assert.match(run.verdict, NAMES_THE_CUT_OFF_FILE, run.output);
  assert.equal(run.status, EXIT_SIGTERM, run.output);
});

for (const [when, hung] of [["a test runs", HANGS_AND_SAYS_ITS_WORKER], ["it loads", HANGS_AS_IT_LOADS]] as const) {
  test(`a file whose worker alone is sent SIGTERM while ${when} is named, and the run is red`, async () => {
    const run = await runFixture({ files: { ...THREE, "c.test.mjs": hung }, overrides: SAYS_WORKER_LOGS, end: WORKER_FIRST });
    assert.match(run.verdict, NAMES_THE_CUT_OFF_FILE, run.output);
    assert.notEqual(run.status, 0, run.output);
  });
}
