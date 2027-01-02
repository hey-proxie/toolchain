/** The sorting of a real consumer's results, and the whole run of one offline: a local checkout and two small packages in place of the registry. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { sandboxGitEnv } from "../../src/lib/git-env.ts";
import { copyAt, fetchSource } from "./copies.ts";
import { chosen, runConsumer, type Consumer, type Downstream } from "./downstream.ts";
import { writeFiles } from "./files.ts";
import { withSpecs } from "./manifests.ts";
import { classify, failedTests, needsCandidate, renderReport, type Difference, type Outcome } from "./results.ts";
import { createSandbox, type Sandbox } from "./sandbox.ts";
import type { Tarball } from "./tarball.ts";
import { usedImports } from "./used-imports.ts";

const outcome = (change: Partial<Outcome> = {}): Outcome => ({ ok: true, stdout: "", output: "", failed: [], passed: 0, ...change });
const red = (failed: string[] = [], change: Partial<Outcome> = {}): Outcome => outcome({ ok: false, failed, passed: 3, ...change });
const HARNESS: Difference = { kind: "harness-difference", says: "registry version", reason: "why", only: ["a.test.ts"] };

test("a check is sorted by what is red only with the candidate", () => {
  const result = (...args: Parameters<typeof classify>) => classify(...args).result;
  assert.equal(result({}, outcome(), outcome()), "pass");
  assert.equal(result({}, red(), null), "baseline-failure");
  assert.equal(result({}, outcome(), red()), "candidate-regression");
  assert.equal(result({}, red(["a > x"]), red(["a > x"])), "baseline-failure");
  assert.equal(result({}, red(["a > x"]), outcome({ passed: 4 })), "baseline-failure");
  assert.deepEqual(classify({}, red(["a > x"]), red(["a > x", "b > y"], { passed: 2 })), { result: "candidate-regression", found: ["b > y"] });
  assert.equal(result({}, red(["a > x"]), red()), "candidate-regression", "a candidate that names no failed test broke another way");
  assert.deepEqual(classify({}, outcome(), red([], { passed: 0 })).found, ["the command is red"]);
});

test("a passing test that is skipped or never collected with the candidate is a regression", () => {
  assert.deepEqual(classify({}, outcome({ passed: 3 }), outcome({ passed: 1 })), { result: "candidate-regression", found: ["1 pass, 3 today"] });
  assert.equal(classify({}, red(["a > x"]), red(["a > x"], { passed: 2 })).result, "candidate-regression");
});

test("stdout must match only where the check says so", () => {
  assert.equal(classify({}, outcome({ stdout: "a" }), outcome({ stdout: "b" })).result, "pass");
  assert.equal(classify({ same: true }, outcome({ stdout: "a" }), outcome({ stdout: "b" })).result, "candidate-regression");
  assert.equal(classify({ same: true }, outcome({ stdout: "a" }), outcome({ stdout: "a" })).result, "pass");
});

test("a declared difference explains the failure it names, in the files it names, and nothing else", () => {
  const check = { difference: HARNESS };
  const today = outcome({ passed: 3 });
  const failing = (messages: Record<string, string>) => red(Object.keys(messages), { messages, passed: 3 - Object.keys(messages).length, output: "a registry version" });
  const result = (messages: Record<string, string>) => classify(check, today, failing(messages)).result;
  assert.equal(result({ "a.test.ts > pins": "needs a registry version" }), "harness-difference");
  assert.equal(result({ "a.test.ts": "needs a registry version" }), "harness-difference");
  assert.equal(result({ "a.test.ts > pins": "TypeError: boom" }), "candidate-regression", "the run's output naming it is not enough");
  assert.equal(result({ "a.test.ts > pins": "needs a registry version", "a.test.ts > other": "TypeError" }), "candidate-regression");
  assert.equal(result({ "b.test.ts > other": "needs a registry version" }), "candidate-regression");
  const unnamed = red([], { output: "a registry version", passed: 3 });
  assert.equal(classify({ difference: { ...HARNESS, only: undefined } }, today, unnamed).result, "harness-difference", "a command with no records is read by its output");
  assert.equal(classify(check, today, unnamed).result, "candidate-regression", "and names no file a limited difference allows");
});

test("the candidate is run unless today's red copy names nothing to compare", () => {
  assert.equal(needsCandidate(outcome()), true);
  assert.equal(needsCandidate(red(["a"])), true);
  assert.equal(needsCandidate(red()), false);
});

test("the failed tests of run records are named with their messages, and only passing tests are counted", () => {
  const records = [
    { summary: { tests: 3, passedTests: 1 }, files: [{ testPath: "a.test.ts", status: "fail", results: [{ fullName: "group > bad", status: "fail", errors: [{ message: "no" }] }, { fullName: "good", status: "pass" }] }] },
    { files: [{ testPath: "b.test.ts", status: "fail", results: [], errors: [{ message: "did not load" }] }, { testPath: "c.test.ts", status: "pass" }], unhandledErrors: [{ message: "late" }] },
  ];
  const both = { files: [{ testPath: "d.test.ts", status: "fail", results: [{ fullName: "bad", status: "fail" }], errors: [{ message: "teardown" }] }] };
  assert.deepEqual(failedTests([both, {}]).failed, ["d.test.ts", "d.test.ts > bad"], "a file's own error is named beside its failed test");
  assert.deepEqual(failedTests(records), {
    failed: ["a.test.ts > group > bad", "b.test.ts", "unhandled error: late"],
    passed: 1,
    messages: { "a.test.ts > group > bad": "no", "b.test.ts": "did not load", "unhandled error: late": "late" },
  });
});

test("the failed tests of an rstest 1.x report are named, which says failed and not fail (HEY-709)", () => {
  const report = { files: [
    { testPath: "a.test.ts", status: "failed", results: [{ fullName: "bad", status: "failed" }, { fullName: "good", status: "passed" }] },
    { testPath: "b.test.ts", status: "failed", results: [] },
  ] };
  assert.deepEqual(failedTests([report]).failed, ["a.test.ts > bad", "b.test.ts"]);
});

test("the report keeps one row to a line", () => {
  const text = renderReport([{ repository: "example-org/a", commit: "0123456789", today: "1.0.0", supplied: false, rows: [{ check: "c", result: "pass", detail: "x | y\nz" }] }]);
  assert.equal(text.split("\n")[2], "| `example-org/a` | 0123456 | 1.0.0 | c | pass | x \\| y z |");
});

test("the value names a consumer imports are read from each specifier of the package, and its types are not", () => {
  const source = [
    'import def, { a as b, type T, c } from "@example-org/tool/one";',
    'import type { U } from "@example-org/tool/two";',
    'export { d } from "@example-org/tool/one";',
    'import * as all from "@example-org/tool/three";',
    'import "@example-org/tool/four";',
    'import { e } from "@example-org/tool-other/five";',
    'import base from "@example-org/tool/tsconfig.base.json";',
    '// import { f } from "@example-org/tool/six";',
    'import {\n  g, // why\n  h,\n} from "@example-org/tool/seven";',
    'const later = await import("@example-org/tool/eight");',
  ].join("\n");
  assert.deepEqual(usedImports([source], "@example-org/tool"), {
    "@example-org/tool/eight": [], "@example-org/tool/four": [], "@example-org/tool/one": ["a", "c", "d", "default"],
    "@example-org/tool/seven": ["g", "h"], "@example-org/tool/three": [],
  });
});

test("only a name a manifest declares is pointed elsewhere", () => {
  const manifest = { name: "x", devDependencies: { a: "1", b: "2" }, dependencies: { c: "3" } };
  assert.deepEqual(withSpecs(manifest, { a: "file:a.tgz", d: "file:d.tgz" }), { name: "x", devDependencies: { a: "file:a.tgz", b: "2" }, dependencies: { c: "3" } });
});

test("the consumers run in the order downstream.json lists them, each at its pinned commit", () => {
  const consumer: Consumer = { install: "pnpm", imports: "t", checks: [] };
  const downstream: Downstream = { consumers: { "example-org/b": consumer, "example-org/a": consumer } };
  const matrix = [{ name: "example-org/a", commit: "1" }, { name: "example-org/b", commit: "2" }];
  assert.deepEqual(chosen(downstream, matrix, undefined).map(({ pinned }) => pinned), [{ name: "example-org/b", commit: "2" }, { name: "example-org/a", commit: "1" }]);
  assert.deepEqual(chosen(downstream, matrix, ["a"]).map(({ pinned }) => pinned.name), ["example-org/a"]);
  assert.throws(() => chosen(downstream, matrix, ["c"]), /no consumer c/);
  assert.throws(() => chosen(downstream, [], ["a"]), /pins no commit for example-org\/a/);
});

test("the shipped downstream file pins every consumer it names in the matrix", () => {
  const read = (file: string): unknown => JSON.parse(readFileSync(fileURLToPath(new URL(`../../docs/consumers/${file}`, import.meta.url)), "utf8"));
  assert.ok(chosen(read("downstream.json") as Downstream, read("revisions.json") as { name: string; commit: string }[], undefined).length >= 10);
});

const NAME = "@example-org/tool";

/** A package of one export, packed, with its files kept unpacked beside it as the candidate's are. */
function packed(sandbox: Sandbox, version: string, source: string): Tarball {
  const dir = sandbox.dir(`package-${version}`);
  writeFiles(dir, { "package.json": JSON.stringify({ name: NAME, version, type: "module", exports: { "./one": "./one.mjs" } }), "one.mjs": source });
  sandbox.run("npm", ["pack"], { cwd: dir });
  const path = join(dir, `example-org-tool-${version}.tgz`);
  sandbox.run("tar", ["-xzf", path], { cwd: dir });
  return { path, unpacked: join(dir, "package") };
}

function checkout(sandbox: Sandbox, today: Tarball, use = `import { a, b } from "${NAME}/one";\n`): { supplied: string; commit: string } {
  const supplied = sandbox.dir("supplied");
  const repository = join(supplied, "widget");
  writeFiles(repository, {
    "package.json": JSON.stringify({ name: "widget", devDependencies: { [NAME]: `file:${today.path}` } }),
    "use.mjs": use,
  });
  const git = (...args: string[]): string => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.invalid", ...args], { cwd: repository, env: sandboxGitEnv(), encoding: "utf8" });
  git("init", "--quiet");
  git("add", "--all");
  git("commit", "--quiet", "--message", "one");
  return { supplied, commit: git("rev-parse", "HEAD").trim() };
}

const CONSUMER: Consumer = {
  install: "npm-temporary",
  imports: NAME,
  checks: [
    { id: "same", run: ["node", "-e", "console.log(process.cwd())"], same: true },
    { id: "version", run: ["node", "-p", `require("{prefix}/node_modules/${NAME}/package.json").version`], same: true },
    { id: "red today", run: ["node", "-e", "process.exit(1)"] },
    { id: "prefix", run: ["node", "-e", "console.log('{prefix}')"], same: true },
    { id: "explained", run: ["node", "-p", `require("{prefix}/node_modules/${NAME}/package.json").version === "1.0.0" || process.exit(1)`], difference: { kind: "migration-difference", says: "", reason: "the version moved" } },
  ],
  notRun: [{ id: "windows", result: "platform-dependent", reason: "Linux" }],
};

const results = (rows: { check: string; result: string }[]) => Object.fromEntries(rows.map(({ check, result }) => [check, result]));

test("one consumer run: the candidate is proved loaded, and a name it lost is a regression", () => {
  const sandbox = createSandbox();
  try {
    const today = packed(sandbox, "1.0.0", "export const a = 1, b = 2;\n");
    const tarball = packed(sandbox, "2.0.0", "export const a = 1;\n");
    const { supplied, commit } = checkout(sandbox, today);
    const report = runConsumer({ sandbox, tarball, supplied }, { name: "example-org/widget", commit }, CONSUMER);
    assert.equal(report.today, "1.0.0");
    assert.equal(report.supplied, true);
    assert.deepEqual(results(report.rows), {
      install: "pass", "candidate loaded": "pass", "used exports": "candidate-regression", same: "pass", version: "candidate-regression",
      "red today": "baseline-failure", prefix: "pass", explained: "migration-difference", windows: "platform-dependent",
    });
    const detail = (id: string): string => report.rows.find(({ check }) => check === id)?.detail ?? "";
    assert.match(detail("used exports"), /@example-org\/tool\/one has no b/);
    assert.match(detail("used exports"), /present 3 of 3/);
    assert.match(detail("explained"), /the version moved/);
    assert.doesNotMatch(detail("version"), /present|the version moved/);
  } finally {
    sandbox.remove();
  }
});

test("a candidate that does not install is the candidate's regression, and nothing else is put in its place", () => {
  const sandbox = createSandbox();
  try {
    const today = packed(sandbox, "1.0.0", "export const a = 1, b = 2;\n");
    const { supplied, commit } = checkout(sandbox, today);
    const tarball = { path: join(sandbox.root, "absent.tgz"), unpacked: today.unpacked };
    const report = runConsumer({ sandbox, tarball, supplied }, { name: "example-org/widget", commit }, CONSUMER);
    assert.deepEqual(results(report.rows), {
      install: "candidate-regression", "used exports": "not run", same: "not run", version: "not run", "red today": "baseline-failure", prefix: "not run", explained: "not run", windows: "platform-dependent",
    });
    assert.match(report.rows.find(({ check }) => check === "red today")?.detail ?? "", /the candidate was not run: it did not install/);
  } finally {
    sandbox.remove();
  }
});

test("a name missing today does not hide another the candidate loses", () => {
  const sandbox = createSandbox();
  try {
    const today = packed(sandbox, "1.0.0", "export const a = 1;\n");
    const tarball = packed(sandbox, "2.0.0", "export const other = 1;\n");
    const { supplied, commit } = checkout(sandbox, today);
    const report = runConsumer({ sandbox, tarball, supplied }, { name: "example-org/widget", commit }, { ...CONSUMER, checks: [] });
    const used = report.rows.find(({ check }) => check === "used exports");
    assert.equal(used?.result, "candidate-regression");
    assert.match(used?.detail ?? "", /only with the candidate: @example-org\/tool\/one has no a \(1\)/);
  } finally {
    sandbox.remove();
  }
});

test("a green command that should have left a run record and left none is not a pass", () => {
  const sandbox = createSandbox();
  try {
    const today = packed(sandbox, "1.0.0", "export const a = 1, b = 2;\n");
    const { supplied, commit } = checkout(sandbox, today);
    const checks = [{ id: "tests", run: ["node", "-e", ""], records: "records" }];
    const report = runConsumer({ sandbox, tarball: today, supplied }, { name: "example-org/widget", commit }, { ...CONSUMER, checks });
    assert.equal(results(report.rows).tests, "baseline-failure");
  } finally {
    sandbox.remove();
  }
});

test("a repository whose manifests do not declare the package has no copy to compare", () => {
  const sandbox = createSandbox();
  try {
    const { supplied, commit } = checkout(sandbox, { path: "/absent.tgz", unpacked: "" });
    const source = join(supplied, "widget");
    assert.throws(() => copyAt(sandbox, source, { name: "example-org/widget", commit, side: "today", imports: "@example-org/other" }), /no manifest of example-org\/widget declares/);
  } finally {
    sandbox.remove();
  }
});

test("a consumer that cannot be fetched still names each check it did not run", () => {
  const sandbox = createSandbox();
  try {
    const { supplied } = checkout(sandbox, { path: "/absent.tgz", unpacked: "" });
    const report = runConsumer({ sandbox, tarball: { path: "", unpacked: "" }, supplied }, { name: "example-org/widget", commit: "0".repeat(40) }, CONSUMER);
    assert.deepEqual(results(report.rows), { fetch: "inaccessible", same: "not run", version: "not run", "red today": "not run", prefix: "not run", explained: "not run", windows: "platform-dependent" });
  } finally {
    sandbox.remove();
  }
});

test("a consumer that imports nothing from the package has nothing for the probe to show", () => {
  const sandbox = createSandbox();
  try {
    const today = packed(sandbox, "1.0.0", "export const a = 1;\n");
    const { supplied, commit } = checkout(sandbox, today, "export {};\n");
    const report = runConsumer({ sandbox, tarball: today, supplied }, { name: "example-org/widget", commit }, { ...CONSUMER, checks: [] });
    assert.equal(results(report.rows)["used exports"], "skipped");
  } finally {
    sandbox.remove();
  }
});

test("a commit the supplied checkout does not hold is refused, not fetched", () => {
  const sandbox = createSandbox();
  try {
    const { supplied } = checkout(sandbox, { path: "/absent.tgz", unpacked: "" });
    assert.throws(() => fetchSource(sandbox, { name: "example-org/widget", commit: "0".repeat(40) }, { supplied, history: false }), /cat-file/);
  } finally {
    sandbox.remove();
  }
});
