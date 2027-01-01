/** The sorting of a real consumer's results, and the whole run of one offline: a local checkout and two small packages in place of the registry. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { sandboxGitEnv } from "../../src/lib/git-env.ts";
import { fetchSource } from "./copies.ts";
import { chosen, runConsumer, type Consumer, type Downstream } from "./downstream.ts";
import { writeFiles } from "./files.ts";
import { withSpecs } from "./manifests.ts";
import { classify, failedTests, needsCandidate, renderReport, type Difference, type Outcome } from "./results.ts";
import { createSandbox, type Sandbox } from "./sandbox.ts";
import type { Tarball } from "./tarball.ts";
import { usedImports } from "./used-imports.ts";

const outcome = (change: Partial<Outcome> = {}): Outcome => ({ ok: true, stdout: "", output: "", failed: [], tests: 0, ...change });
const red = (failed: string[] = [], change: Partial<Outcome> = {}): Outcome => outcome({ ok: false, failed, tests: 3, ...change });
const HARNESS: Difference = { kind: "harness-difference", says: "registry version", reason: "why", only: ["a.test.ts"] };

test("a check is sorted by what is red only with the candidate", () => {
  const result = (...args: Parameters<typeof classify>) => classify(...args).result;
  assert.equal(result({}, outcome(), outcome()), "pass");
  assert.equal(result({}, red(), null), "baseline-failure");
  assert.equal(result({}, outcome(), red()), "candidate-regression");
  assert.equal(result({}, red(["a > x"]), red(["a > x"])), "baseline-failure");
  assert.equal(result({}, red(["a > x"]), outcome({ tests: 3 })), "baseline-failure");
  assert.deepEqual(classify({}, red(["a > x"]), red(["a > x", "b > y"])), { result: "candidate-regression", found: ["b > y"] });
  assert.equal(result({}, red(["a > x"]), red()), "candidate-regression", "a candidate that names no failed test broke another way");
  assert.equal(result({}, outcome({ tests: 3 }), outcome({ tests: 2 })), "candidate-regression", "a green run of fewer tests");
  assert.equal(result({}, red(["a > x"]), red(["a > x"], { tests: 2 })), "candidate-regression");
});

test("stdout must match only where the check says so", () => {
  assert.equal(classify({}, outcome({ stdout: "a" }), outcome({ stdout: "b" })).result, "pass");
  assert.equal(classify({ same: true }, outcome({ stdout: "a" }), outcome({ stdout: "b" })).result, "candidate-regression");
  assert.equal(classify({ same: true }, outcome({ stdout: "a" }), outcome({ stdout: "a" })).result, "pass");
});

test("a declared difference explains the failure it names, in the files it names, and nothing else", () => {
  const check = { difference: HARNESS };
  const today = outcome({ tests: 3 });
  const says = { output: "needs a registry version" };
  assert.equal(classify(check, today, red(["a.test.ts > pins"], says)).result, "harness-difference");
  assert.equal(classify(check, today, red(["a.test.ts"], says)).result, "harness-difference");
  assert.equal(classify(check, today, red(["a.test.ts > pins"], { output: "something else" })).result, "candidate-regression");
  assert.equal(classify(check, today, red(["a.test.ts > pins", "b.test.ts > other"], says)).result, "candidate-regression");
});

test("the candidate is run unless today's red copy names nothing to compare", () => {
  assert.equal(needsCandidate(outcome()), true);
  assert.equal(needsCandidate(red(["a"])), true);
  assert.equal(needsCandidate(red()), false);
});

test("the failed tests of run records are named, a file that did not load by its path", () => {
  const records = [
    { summary: { tests: 2 }, files: [{ testPath: "a.test.ts", status: "fail", results: [{ fullName: "group > bad", status: "fail" }, { fullName: "good", status: "pass" }] }] },
    { summary: { tests: 0 }, files: [{ testPath: "b.test.ts", status: "fail", results: [], errors: [{}] }, { testPath: "c.test.ts", status: "pass" }] },
  ];
  assert.deepEqual(failedTests(records), { failed: ["a.test.ts > group > bad", "b.test.ts"], tests: 2 });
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
  ].join("\n");
  assert.deepEqual(usedImports([source], "@example-org/tool"), {
    "@example-org/tool/four": [], "@example-org/tool/one": ["a", "c", "d", "default"], "@example-org/tool/three": [],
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

function checkout(sandbox: Sandbox, today: Tarball): { supplied: string; commit: string } {
  const supplied = sandbox.dir("supplied");
  const repository = join(supplied, "widget");
  writeFiles(repository, {
    "package.json": JSON.stringify({ name: "widget", devDependencies: { [NAME]: `file:${today.path}` } }),
    "use.mjs": `import { a, b } from "${NAME}/one";\n`,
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
      "red today": "baseline-failure", windows: "platform-dependent",
    });
    assert.match(report.rows.find(({ check }) => check === "used exports")?.detail ?? "", /@example-org\/tool\/one has no b/);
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
      install: "candidate-regression", "used exports": "not run", same: "not run", version: "not run", "red today": "baseline-failure", windows: "platform-dependent",
    });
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
