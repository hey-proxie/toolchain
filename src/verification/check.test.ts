/**
 * `toolchain check` over real rstest runs, through the BUILT `toolchain` bin and config, as a repository has them (HEY-683). Each repository is
 * written to disk with this package's own rstest linked in.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { Ajv2020 } from "ajv/dist/2020.js";
import { isVerifiedPass, readVerificationDocument, type VerificationDocument } from "../verification.ts";
import { writeRepository } from "./test-repository.ts";

const PACKAGE = resolve(import.meta.dirname, "..", "..");
const BIN = join(PACKAGE, "dist", "toolchain-cli.mjs");
const CONFIG = pathToFileURL(join(PACKAGE, "dist", "rstest-config.mjs")).href;
const validate = new Ajv2020({ strict: false }).compile(JSON.parse(readFileSync(join(PACKAGE, "schemas/verification.v1.json"), "utf8")) as object);
const RUN_LIMIT_MS = 90_000;

const PASSING = `import { test } from "node:test";\ntest("settles", () => { console.log("PRINTED BY A TEST"); });\n`;
const testing = (body: string): string => `import { test } from "node:test";\n${body}\n`;
/** rstest stops a test's own `process.kill` of its worker, so another program sends the signal. */
const DYING = testing('import { execFileSync } from "node:child_process";\ntest("dies", () => { execFileSync("kill", ["-9", String(process.pid)]); });');
const config = (extra = "", before = ""): string => [
  `import { defineToolchainConfig } from ${JSON.stringify(CONFIG)};`,
  before,
  `const shared = defineToolchainConfig({ root: import.meta.dirname, include: ["*.test.mjs"] });`,
  `export default { ...shared, ${extra} };`,
  "",
].join("\n");
const manifest = (scripts: Record<string, string> = { test: "rstest run" }): string =>
  JSON.stringify({ name: "widget", type: "module", scripts, devDependencies: { "@rstest/core": "^0.12.3" } });

function repository(files: Record<string, string>): string {
  const root = writeRepository({ "package.json": manifest(), "rstest.config.mjs": config(), ...files });
  mkdirSync(join(root, "node_modules", "@rstest"), { recursive: true });
  symlinkSync(join(PACKAGE, "node_modules", "@rstest", "core"), join(root, "node_modules", "@rstest", "core"));
  mkdirSync(join(root, "node_modules", ".bin"));
  symlinkSync(join(PACKAGE, "node_modules", "@rstest", "core", "bin", "rstest.js"), join(root, "node_modules", ".bin", "rstest"));
  return root;
}

type Answer = { code: number | null; document: VerificationDocument; stderr: string };

/** One `check --json`: stdout is exactly one document, which the schema holds. `end` sends a signal once stderr holds `when`. */
async function check(root: string, { args = ["--full"], env = {}, end }: { args?: string[]; env?: Record<string, string>; end?: { signal: NodeJS.Signals; when: string } } = {}): Promise<Answer> {
  const clean = { PATH: process.env.PATH ?? "", HOME: process.env.HOME ?? "", ...env };
  // Its own process group, so that nothing of a run that overran is left behind.
  const child = spawn(process.execPath, [BIN, "check", ...args, "--json"], { cwd: root, env: clean, detached: true });
  let stdout = "";
  let stderr = "";
  let sent = false;
  child.stdout.on("data", (chunk: Buffer) => void (stdout += chunk.toString()));
  child.stderr.on("data", (chunk: Buffer) => {
    stderr += chunk.toString();
    if (end && !sent && stderr.includes(end.when)) sent = child.kill(end.signal);
  });
  const limit = setTimeout(() => process.kill(-(child.pid as number), "SIGKILL"), RUN_LIMIT_MS);
  const code = await new Promise<number | null>((done) => child.on("close", (status) => done(status)));
  clearTimeout(limit);
  const document = readVerificationDocument(stdout);
  assert.ok(validate(document), JSON.stringify(validate.errors));
  return { code, document, stderr };
}

const paths = (list: { path: string }[] | undefined): string[] => (list ?? []).map(({ path }) => path).sort();
const codes = ({ problems }: VerificationDocument): string[] => problems.map(({ code }) => code);
const summary = ({ code, document }: Answer): unknown[] => [code, document.status, codes(document)];

test("a green run: the files and tests, the evidence, and what the run printed on stderr", async () => {
  const root = repository({ "a.test.mjs": PASSING, "b.test.mjs": PASSING });
  const answer = await check(root);
  const { document, stderr } = answer;
  assert.deepEqual(summary(answer), [0, "pass", []], stderr);
  assert.equal(document.kind, "result");
  assert.ok(isVerifiedPass(document));
  assert.deepEqual(paths(document.files?.planned), ["a.test.mjs", "b.test.mjs"]);
  assert.deepEqual(paths(document.files?.started), ["a.test.mjs", "b.test.mjs"]);
  assert.deepEqual(paths(document.files?.completed), ["a.test.mjs", "b.test.mjs"]);
  assert.deepEqual([document.files?.missing, document.signal], [[], null]);
  assert.deepEqual(document.tests, { passed: 2, failed: 0, skipped: 0, todo: 0 });
  assert.deepEqual(document.stages?.map(({ name, status }) => [name, status]), [["rstest", "pass"]]);
  assert.deepEqual(document.artifacts?.map(({ kind, path }) => [kind, existsSync(join(root, path))]), [["run-record", true], ["rstest-report", true]]);
  assert.match(stderr, /PRINTED BY A TEST/);
  assert.match(stderr, /VERDICT pass: 2 tests in 2 files|"status": "pass"|✓/);
});

test("a failing test is failed, exit 1, and --changed says that it ran everything", async () => {
  const answer = await check(repository({ "a.test.mjs": testing('test("no", () => { throw new Error("no"); });') }), { args: ["--changed"] });
  assert.deepEqual(summary(answer), [1, "failed", []], answer.stderr);
  assert.deepEqual([answer.document.mode, answer.document.fallbackReasons, answer.document.tests?.failed], ["changed", ["git-failed", "selection-in-shadow"], 1]);
});

test("a worker that dies is infrastructure-error, exit 2, not a failed test", async () => {
  const answer = await check(repository({ "a.test.mjs": DYING }));
  assert.deepEqual(summary(answer), [2, "infrastructure-error", ["WORKER_INTERRUPTED"]], answer.stderr);
});

test("a failed test beside a dead worker is failed", async () => {
  const answer = await check(repository({
    "a.test.mjs": DYING,
    "b.test.mjs": testing('test("no", () => { throw new Error("no"); });'),
  }));
  assert.deepEqual(summary(answer), [1, "failed", ["WORKER_INTERRUPTED"]], answer.stderr);
});

test("a signal is passed on: cancelled, exit 128 plus its number, and the file with no result is named", async () => {
  const hanging = testing('test("hangs", () => new Promise(() => { process.stderr.write("HANGING\\n"); setInterval(() => {}, 1000); }));');
  const answer = await check(repository({ "a.test.mjs": hanging }), { end: { signal: "SIGTERM", when: "HANGING" } });
  assert.deepEqual([answer.code, answer.document.status, answer.document.signal], [143, "cancelled", "SIGTERM"], answer.stderr);
  assert.deepEqual(paths(answer.document.files?.missing), ["a.test.mjs"]);
});

test("a run killed outright leaves no record: infrastructure-error, every file missing, exit 128 plus the signal", async () => {
  const answer = await check(repository({ "a.test.mjs": testing('test("kills the run", () => { process.kill(process.ppid, "SIGKILL"); });') }));
  assert.deepEqual(summary(answer), [137, "infrastructure-error", ["RUN_LEFT_NO_RECORD"]], answer.stderr);
  assert.deepEqual(paths(answer.document.files?.missing), ["a.test.mjs"]);
  assert.ok(!isVerifiedPass(answer.document));
});

test("a config that does not take its reporters from defineToolchainConfig is never a pass, though rstest exits 0", async () => {
  const answer = await check(repository({ "a.test.mjs": PASSING, "rstest.config.mjs": 'export default { include: ["*.test.mjs"], globals: true };\n' }));
  assert.deepEqual(summary(answer), [2, "infrastructure-error", ["RUN_LEFT_NO_RECORD"]], answer.stderr);
});

test("a refused lease is red, and the suite is started once", async () => {
  const lease = [
    'import { appendFileSync } from "node:fs";',
    'if (process.argv.includes("run")) { appendFileSync(import.meta.dirname + "/starts", "x"); console.error("LEASE REFUSED"); process.exit(1); }',
  ].join("\n");
  const root = repository({ "a.test.mjs": PASSING, "rstest.config.mjs": config("", lease) });
  const answer = await check(root);
  assert.deepEqual(summary(answer), [2, "infrastructure-error", ["RUN_LEFT_NO_RECORD"]], answer.stderr);
  assert.equal(readFileSync(join(root, "starts"), "utf8"), "x");
});

test("an excluded file is not planned and not missing", async () => {
  const root = repository({ "a.test.mjs": PASSING, "ignored.test.mjs": testing('test("no", () => { throw new Error("no"); });'),
    "rstest.config.mjs": config('exclude: ["ignored.test.mjs"]') });
  const answer = await check(root);
  assert.deepEqual(summary(answer), [0, "pass", []], answer.stderr);
  assert.deepEqual(paths(answer.document.files?.planned), ["a.test.mjs"]);
});

test("the options of the test script's call are the run's too", async () => {
  const root = repository({ "a.test.mjs": PASSING, "b.test.mjs": testing('test("no", () => { throw new Error("no"); });'),
    "package.json": manifest({ test: "rstest run --exclude=b.test.mjs 2>&1" }) });
  const answer = await check(root);
  assert.deepEqual(summary(answer), [0, "pass", []], answer.stderr);
  assert.deepEqual(paths(answer.document.files?.planned), ["a.test.mjs"]);
});

test("a call without the word run is a one-shot run", async () => {
  const answer = await check(repository({ "a.test.mjs": PASSING, "package.json": manifest({ test: "rstest" }) }));
  assert.deepEqual(summary(answer), [0, "pass", []], answer.stderr);
});

test("a test script that watches or runs part of the suite is refused, and nothing runs", async () => {
  for (const script of ["rstest watch", "rstest run -w", "rstest run --changed", "rstest run --shard=1/2"]) {
    const answer = await check(repository({ "a.test.mjs": PASSING, "package.json": manifest({ test: script }) }));
    assert.deepEqual(summary(answer), [1, "refused", ["POLICY_VIOLATION"]], script);
    assert.deepEqual(answer.document.stages, [], script);
  }
});

test("no test run is refused: skips only, or no test file", async () => {
  const skipped = await check(repository({ "a.test.mjs": testing('test.skip("later", () => {});') }));
  assert.deepEqual([skipped.code, skipped.document.status, skipped.document.tests?.skipped], [1, "refused", 1], skipped.stderr);
  const none = await check(repository({}));
  assert.deepEqual([none.code !== 0, none.document.status !== "pass", none.document.tests?.passed], [true, true, 0], none.stderr);
});

test("the other steps of the test script run: a failed one before rstest, and after it, are red", async () => {
  const before = await check(repository({ "a.test.mjs": PASSING, "package.json": manifest({ test: "exit 3 && rstest run" }) }));
  assert.deepEqual(summary(before), [2, "infrastructure-error", ["RUN_LEFT_NO_RECORD"]], before.stderr);
  const after = await check(repository({ "a.test.mjs": PASSING, "package.json": manifest({ test: "rstest run && exit 3" }) }));
  assert.deepEqual([after.code, after.document.status], [1, "failed"], after.stderr);
  assert.match(before.document.problems[0].message, /^the suite ended with exit 3,/);
});

test("two calls in one script, through another script and with quoted variables, are one pass over both", async () => {
  const scripts = { test: 'rstest run a.test && npm run second', second: 'NODE_OPTIONS="--no-warnings --no-deprecation" rstest run b.test -c rstest.config.mjs' };
  const answer = await check(repository({ "a.test.mjs": PASSING, "b.test.mjs": PASSING, "package.json": manifest(scripts) }));
  assert.deepEqual(summary(answer), [0, "pass", []], answer.stderr);
  assert.deepEqual([answer.document.tests?.passed, paths(answer.document.files?.completed)], [2, ["a.test.mjs", "b.test.mjs"]]);
});

test("a run killed while another of the script passes is not covered by it", async () => {
  const killing = testing('test("kills the run", () => { process.kill(process.ppid, "SIGKILL"); });');
  const answer = await check(repository({ "a.test.mjs": PASSING, "b.test.mjs": killing, "package.json": manifest({ test: "rstest run b.test; rstest run a.test" }) }));
  assert.deepEqual([answer.code !== 0, answer.document.status, codes(answer.document)], [true, "infrastructure-error", ["RUN_LEFT_NO_RECORD"]], answer.stderr);
});

test("pretest runs before the suite, and a failed one stops it", async () => {
  const build = `node -e "require('node:fs').writeFileSync('built.test.mjs', 'import { test } from \\"node:test\\"; test(1, () => {});')"`;
  const built = await check(repository({ "package.json": manifest({ pretest: build, test: "rstest run" }) }));
  assert.deepEqual(summary(built), [0, "pass", []], built.stderr);
  assert.deepEqual(built.document.stages?.map(({ name }) => name), ["pretest:.", "rstest"]);
  const broken = await check(repository({ "a.test.mjs": PASSING, "package.json": manifest({ pretest: "exit 3", test: "rstest run" }) }));
  assert.deepEqual([broken.code, broken.document.status], [1, "failed"], broken.stderr);
  assert.deepEqual(broken.document.stages?.map(({ name, status }) => [name, status]), [["pretest:.", "failed"], ["rstest", "incomplete"]]);
  assert.deepEqual(broken.document.artifacts, []);
});

test("another program's -c is not rstest's config, and a config a sub-script names is the one run", async () => {
  const other = await check(repository({ "a.test.mjs": PASSING, "package.json": manifest({ test: "sh -c 'echo OTHER STEP' && rstest run" }) }));
  assert.deepEqual(summary(other), [0, "pass", []], other.stderr);
  assert.match(other.stderr, /OTHER STEP/);
  const named = await check(repository({ "a.test.mjs": PASSING, "other.config.mjs": config('include: ["b.test.mjs"]'),
    "b.test.mjs": testing('test("no", () => { throw new Error("no"); });'), "package.json": manifest({ test: "npm run unit", unit: "rstest run -c other.config.mjs" }) }));
  assert.deepEqual(summary(named), [1, "failed", []], named.stderr);
});

test("evidence that cannot be written is still one document, and no pass", async () => {
  const root = repository({ "a.test.mjs": PASSING, "node_modules/.cache": "a file, not a folder" });
  const answer = await check(root);
  assert.deepEqual(summary(answer), [2, "infrastructure-error", ["UNREADABLE_REPOSITORY"]], answer.stderr);
});

/** A step of a script that says when it runs, then waits until a signal, which it names. */
const WAITING = 'for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => { console.error("GOT " + signal); process.exit(1); });\nconsole.error("WAITING"); setInterval(() => {}, 1000);\n';

test("the signal sent is the one passed on to what runs under the script's shell", async () => {
  const root = repository({ "a.test.mjs": PASSING, "wait.mjs": WAITING, "package.json": manifest({ test: "node wait.mjs && rstest run" }) });
  const answer = await check(root, { end: { signal: "SIGINT", when: "WAITING" } });
  assert.deepEqual([answer.code, answer.document.signal], [130, "SIGINT"], answer.stderr);
  assert.match(answer.stderr, /GOT SIGINT/);
});

const workspace = (rootScripts: Record<string, string>, member: Record<string, string>): string => repository({
  "package.json": JSON.stringify({ name: "root", workspaces: ["packages/*"], scripts: rootScripts }),
  "rstest.config.mjs": "",
  "wait.mjs": WAITING,
  "packages/one/package.json": manifest(member),
  "packages/one/rstest.config.mjs": config(),
  "packages/one/a.test.mjs": PASSING,
});

test("a signal during a pretest ends all of it, starts no other and runs no suite", async () => {
  const root = workspace({ pretest: "echo first && node wait.mjs; echo after", test: "echo" }, { pretest: "echo MEMBER-PRETEST-RAN", test: "rstest run" });
  rmSync(join(root, "rstest.config.mjs"));
  const started = Date.now();
  const answer = await check(root, { end: { signal: "SIGTERM", when: "WAITING" } });
  assert.deepEqual([answer.code, answer.document.status], [143, "cancelled"], answer.stderr);
  assert.ok(Date.now() - started < RUN_LIMIT_MS / 2, "what the pretest started was left running");
  assert.doesNotMatch(answer.stderr, /MEMBER-PRETEST-RAN\n/);
  assert.deepEqual(answer.document.stages?.map(({ status }) => status), ["cancelled", "cancelled"]);
});

test("a failed root pretest stops a member's suite, where the root has no check", async () => {
  const root = workspace({ pretest: "exit 3" }, { test: "rstest run" });
  rmSync(join(root, "rstest.config.mjs"));
  const answer = await check(root);
  assert.deepEqual(answer.document.stages?.map(({ name, status }) => [name, status]), [["pretest:.", "failed"], ["rstest:packages/one", "incomplete"]], answer.stderr);
});

test("a repository with nothing to check is refused as its plan is, and nothing runs", async () => {
  const answer = await check(writeRepository({ "package.json": JSON.stringify({ name: "website" }) }));
  assert.deepEqual(summary(answer), [1, "refused", ["NOTHING_TO_CHECK"]], answer.stderr);
});

test("a config the override file picks is run, not the one the test script names", async () => {
  const answer = await check(repository({
    "a.test.mjs": PASSING,
    // The script's config runs the passing file alone, so running it instead of the picked one would pass.
    "rstest.config.mjs": config('include: ["a.test.mjs"]'),
    "other.config.mjs": config('include: ["b.test.mjs"]'),
    "b.test.mjs": testing('test("no", () => { throw new Error("no"); });'),
    "toolchain.config.json": '{"rstest":{".":"other.config.mjs"}}',
    "package.json": manifest({ test: "rstest run -c rstest.config.mjs" }),
  }));
  assert.deepEqual(summary(answer), [1, "failed", []], answer.stderr);
});

test("the evidence of the last 20 runs is kept", async () => {
  const older = Array.from({ length: 25 }, (_, at) => [`node_modules/.cache/toolchain/2000-01-${String(at + 1).padStart(2, "0")}/x`, ""]);
  const root = repository({ "a.test.mjs": PASSING, ...Object.fromEntries(older) });
  await check(root);
  const kept = readdirSync(join(root, "node_modules", ".cache", "toolchain")).sort();
  assert.deepEqual([kept.length, kept[0]], [20, "2000-01-07"]);
});

test("check started inside its own run is refused", async () => {
  const answer = await check(repository({ "a.test.mjs": PASSING }), { env: { TOOLCHAIN_INSIDE_CHECK: "1" } });
  assert.deepEqual(summary(answer), [1, "refused", ["SCRIPT_CALLS_ITSELF"]]);
  assert.deepEqual(answer.document.stages, []);
});

test("a missing rstest says what to run, and nothing runs", async () => {
  const root = writeRepository({ "package.json": manifest(), "rstest.config.mjs": config(), "a.test.mjs": PASSING });
  const answer = await check(root);
  assert.deepEqual(summary(answer), [2, "infrastructure-error", ["TOOL_MISSING"]], answer.stderr);
  assert.equal(answer.document.problems[0].command, "npm install");
});

test("each package's suite runs with its own config, even where a root config includes its files", async () => {
  const root = repository({
    "package.json": JSON.stringify({ name: "root", workspaces: ["packages/*"], scripts: { test: "rstest run", pretest: "echo ROOT PRETEST" } }),
    "rstest.config.mjs": config('include: ["**/*.test.mjs"]'),
    "packages/one/package.json": manifest(),
    "packages/one/rstest.config.mjs": config("", 'if (process.argv.includes("run")) throw new Error("the member config ran");'),
    "packages/one/a.test.mjs": PASSING,
  });
  const answer = await check(root);
  assert.equal(answer.document.status, "infrastructure-error", answer.stderr);
  assert.match(answer.stderr, /ROOT PRETEST[\s\S]*the member config ran/);
});

test("a root that only depends on rstest is no check beside a member's, and its pretest still runs", async () => {
  const root = repository({
    "package.json": JSON.stringify({ name: "root", workspaces: ["packages/*"], scripts: { pretest: "echo ROOT PRETEST" }, devDependencies: { "@rstest/core": "^0.12.3" } }),
    "rstest.config.mjs": "",
    "packages/one/package.json": manifest(),
    "packages/one/rstest.config.mjs": config(),
    "packages/one/a.test.mjs": PASSING,
  });
  rmSync(join(root, "rstest.config.mjs"));
  const answer = await check(root);
  assert.deepEqual(summary(answer), [0, "pass", []], answer.stderr);
  assert.deepEqual(answer.document.stages?.map(({ name }) => name), ["pretest:.", "rstest:packages/one"]);
});
