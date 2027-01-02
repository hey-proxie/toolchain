/**
 * What `--changed` chooses (HEY-684), over a workspace written to disk with real git and this package's own rstest. The faults are SYNTHETIC: one
 * source of the fixture is broken at a time, everything runs, and no failed test file may be outside what would have been chosen.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { readVerificationDocument, type VerificationDocument } from "../verification.ts";
import { sandboxGitEnv } from "../lib/git-env.ts";
import { runChild } from "./child.ts";
import { plan } from "./commands.ts";
import { describeDocument } from "./human.ts";
import { providersFor } from "./providers.ts";
import { takesFiles } from "./scripts.ts";
import { writeRepository } from "./test-repository.ts";

const PACKAGE = resolve(import.meta.dirname, "..", "..");
const BIN = join(PACKAGE, "dist", "toolchain-cli.mjs");
const CONFIG = pathToFileURL(join(PACKAGE, "dist", "rstest-config.mjs")).href;
const RANGES = { node: ">=22.15.0", rstest: "^0.12.3" };

const testing = (imports: string, body: string): string => `import { test } from "node:test";\nimport assert from "node:assert/strict";\n${imports}\ntest("holds", async () => { ${body} });\n`;
const config = (before = ""): string => [
  `import { defineToolchainConfig } from ${JSON.stringify(CONFIG)};`,
  'import { join } from "node:path";',
  before,
  'const shared = defineToolchainConfig({ root: import.meta.dirname, include: ["packages/*/test/*.test.ts"] });',
  'export default { ...shared, setupFiles: ["./setup.ts"], resolve: { alias: { "@shared": join(import.meta.dirname, "packages/core/src/shared.ts") } } };',
  "",
].join("\n");
const json = (value: unknown): string => JSON.stringify(value);

const FILES: Record<string, string> = {
  "package.json": json({ name: "widget", type: "module", workspaces: ["packages/*"], scripts: { test: "rstest run" }, devDependencies: { "@rstest/core": "^0.12.3" } }),
  "pnpm-lock.yaml": "lockfileVersion: 9\n",
  "rstest.config.mjs": config(),
  "setup.ts": "process.env.SET_UP = \"1\";\n",
  ".gitignore": "node_modules/\n",
  ".github/workflows/ci.yml": "on: push\n",
  "README.md": "# widget\n",
  "packages/core/package.json": json({ name: "@w/core", type: "module", exports: "./src/index.ts" }),
  "packages/core/src/index.ts": 'export { add } from "./math.ts";\n',
  "packages/core/src/math.ts": "export const add = (a: number, b: number): number => a + b;\n",
  "packages/core/src/shared.ts": "export const name = \"widget\";\n",
  "packages/core/src/types.ts": "export type Id = string;\n",
  "packages/core/src/late.ts": "export const late = 1;\n",
  "packages/core/data/limit.json": '{"limit":3}\n',
  "packages/core/test/math.test.ts": testing('import { add } from "../src/index.ts";\nimport type { Id } from "../src/types.ts";', 'const two: Id = "2"; assert.equal(String(add(1, 1)), two);'),
  "packages/core/test/shared.test.ts": testing('import { name } from "@shared";', 'assert.equal(name, "widget");'),
  "packages/core/test/late.test.ts": testing("", 'const file = "late"; assert.equal((await import(`../src/${file}.ts`)).late, 1);'),
  "packages/core/test/data.test.ts": testing('import data from "../data/limit.json";', "assert.equal(data.limit, 3);"),
  "packages/app/package.json": json({ name: "@w/app", type: "module", dependencies: { "@w/core": "workspace:*" } }),
  "packages/app/src/total.ts": 'import { add } from "@w/core";\nexport const total = (values: number[]): number => values.reduce(add, 0);\n',
  "packages/app/test/total.test.ts": testing('import { total } from "../src/total.ts";', "assert.equal(total([1, 2]), 3);"),
  "packages/app/test/other.test.ts": testing("", "assert.ok(true);"),
};

const MATH = "packages/core/test/math.test.ts";
const TOTAL = "packages/app/test/total.test.ts";
const OTHER = "packages/app/test/other.test.ts";
const EVERY = ["packages/app/test/other.test.ts", TOTAL, "packages/core/test/data.test.ts", "packages/core/test/late.test.ts", MATH, "packages/core/test/shared.test.ts"];

const git = (root: string, ...args: string[]): void => {
  execFileSync("git", ["-c", "user.name=x", "-c", "user.email=x@example.org", ...args], { cwd: root, env: sandboxGitEnv(), stdio: "pipe" });
};

const commit = (root: string): void => {
  git(root, "add", "-A");
  git(root, "commit", "-qm", "step");
};

function workspace(extra: Record<string, string> = {}, { repository = true } = {}): string {
  const root = writeRepository({ ...FILES, ...extra });
  mkdirSync(join(root, "node_modules", "@rstest"), { recursive: true });
  mkdirSync(join(root, "node_modules", "@w"));
  mkdirSync(join(root, "node_modules", ".bin"));
  symlinkSync(join(PACKAGE, "node_modules", "@rstest", "core"), join(root, "node_modules", "@rstest", "core"));
  symlinkSync(join(PACKAGE, "node_modules", "@rstest", "core", "bin", "rstest.js"), join(root, "node_modules", ".bin", "rstest"));
  symlinkSync(join(root, "packages", "core"), join(root, "node_modules", "@w", "core"));
  if (repository) {
    git(root, "init", "-q", "-b", "main");
    commit(root);
    git(root, "branch", "base");
  }
  return root;
}

const change = (root: string, path: string, text = `${FILES[path] ?? ""}\n// changed\n`): void => {
  mkdirSync(join(root, path, ".."), { recursive: true });
  writeFileSync(join(root, path), text);
};

const env = { PATH: process.env.PATH ?? "", HOME: process.env.HOME ?? "" };
const planned = (root: string, base: string | null = "base", providers = providersFor(RANGES)): VerificationDocument =>
  plan({ root, version: "0.0.0", providers, env, mode: "changed", base: base ?? undefined, trustConfig: true });

type Would = { files: Record<string, string>; reasons: string[] };

function would(document: VerificationDocument): Would {
  const files = document.selection?.wouldSelect.flatMap((one) => one.files ?? []) ?? [];
  return { files: Object.fromEntries(files.map(({ path, reason }) => [path, reason])), reasons: document.fallbackReasons ?? [] };
}

function assertEverything(document: VerificationDocument, ...why: string[]): void {
  const { files, reasons } = would(document);
  assert.deepEqual(reasons, [...why, "selection-in-shadow"]);
  assert.deepEqual(Object.keys(files).sort(), EVERY);
}

test("committed, staged, unstaged and untracked changes are each seen", () => {
  const root = workspace();
  change(root, "packages/core/src/math.ts");
  commit(root);
  change(root, "packages/core/src/shared.ts");
  git(root, "add", "-A");
  change(root, "packages/app/src/total.ts");
  change(root, "packages/app/test/new.test.ts", testing("", "assert.ok(true);"));
  const { files, reasons } = would(planned(root));
  assert.deepEqual(reasons, ["selection-in-shadow"]);
  assert.equal(files[MATH], "reaches:packages/core/src/math.ts");
  assert.equal(files["packages/core/test/shared.test.ts"], "reaches:packages/core/src/shared.ts");
  assert.equal(files[TOTAL], "reaches:packages/app/src/total.ts");
  assert.equal(files["packages/app/test/new.test.ts"], "reaches:packages/app/test/new.test.ts");
});

test("a re-export and a workspace package are followed, and a dependent package's tests all run", () => {
  const root = workspace();
  change(root, "packages/core/src/math.ts");
  const { files } = would(planned(root));
  assert.deepEqual(Object.keys(files).sort(), [OTHER, TOTAL, MATH]);
  assert.deepEqual([files[MATH], files[TOTAL], files[OTHER]],
    ["reaches:packages/core/src/math.ts", "reaches:packages/core/src/math.ts", "depends-on:@w/core"]);
});

test("an alias and an imported data file are followed", () => {
  const root = workspace();
  change(root, "packages/core/src/shared.ts");
  change(root, "packages/core/data/limit.json", '{"limit": 3}\n');
  const { files, reasons } = would(planned(root));
  assert.deepEqual(reasons, ["selection-in-shadow"]);
  assert.equal(files["packages/core/test/shared.test.ts"], "reaches:packages/core/src/shared.ts");
  assert.equal(files["packages/core/test/data.test.ts"], "reaches:packages/core/data/limit.json");
});

test("a test that names a changed file is selected for it", () => {
  const root = workspace({ "packages/core/test/script.test.ts": testing("", 'assert.ok("scripts/math.sh");') });
  change(root, "packages/core/src/math.ts");
  assert.equal(would(planned(root)).files["packages/core/test/script.test.ts"], "names:packages/core/src/math.ts");
});

test("a setup file reaches every test", () => {
  const root = workspace();
  change(root, "setup.ts");
  const { files, reasons } = would(planned(root));
  assert.deepEqual([Object.keys(files).sort(), reasons], [EVERY, ["selection-in-shadow"]]);
});

test("what no import reaches runs everything: a type-only file, a computed import, a document, a deletion and a rename", () => {
  for (const path of ["packages/core/src/types.ts", "packages/core/src/late.ts", "README.md"]) {
    const root = workspace();
    change(root, path);
    assertEverything(planned(root), `not-reached:${path}`);
  }
  const deleted = workspace();
  rmSync(join(deleted, "packages/core/src/shared.ts"));
  assertEverything(planned(deleted), "not-reached:packages/core/src/shared.ts");
  const renamed = workspace();
  renameSync(join(renamed, "packages/core/src/math.ts"), join(renamed, "packages/core/src/sum.ts"));
  change(renamed, "packages/core/src/index.ts", 'export { add } from "./sum.ts";\n');
  assertEverything(planned(renamed), "not-reached:packages/core/src/math.ts");
});

test("a lockfile, a manifest, a CI file and a config run everything, though a test imports one", () => {
  const importing = { "packages/core/test/manifest.test.ts": testing('import manifest from "../package.json";', 'assert.equal(manifest.name, "@w/core");') };
  for (const path of ["pnpm-lock.yaml", "packages/core/package.json", ".github/workflows/ci.yml", "rstest.config.mjs", "tsconfig.json"]) {
    const root = workspace(importing);
    change(root, path, path === "packages/core/package.json" ? `${FILES[path]}\n` : undefined);
    assert.deepEqual(would(planned(root)).reasons, [`widens:${path}`, "selection-in-shadow"]);
  }
});

test("a config the override file picks under any name runs everything", () => {
  const root = workspace({ "suite.mjs": config(), "toolchain.config.json": json({ rstest: { ".": "suite.mjs" } }) });
  change(root, "suite.mjs", config("// changed"));
  assert.deepEqual(would(planned(root)).reasons, ["widens:suite.mjs", "selection-in-shadow"]);
});

test("no base, no merge base, no git and a root inside the repository run everything", () => {
  assertEverything(planned(workspace(), null), "no-base");
  const orphan = workspace();
  git(orphan, "checkout", "-q", "--orphan", "lone");
  // A message of its own: the same tree, time and message would be the very commit `base` names.
  git(orphan, "commit", "-qm", "alone");
  assertEverything(planned(orphan), "no-merge-base");
  assertEverything(planned(workspace({}, { repository: false }), null), "git-failed");
  const inner = workspace();
  assert.deepEqual(would(planned(join(inner, "packages/core"), "base")).reasons, ["not-the-repository-root", "selection-in-shadow"]);
});

test("without --base the base is origin's default branch", () => {
  const root = workspace();
  git(root, "update-ref", "refs/remotes/origin/main", "HEAD");
  change(root, "packages/core/src/shared.ts");
  commit(root);
  assert.equal(would(planned(root, null)).files["packages/core/test/shared.test.ts"], "reaches:packages/core/src/shared.ts");
});

test("an rstest call that fails runs everything", () => {
  const root = workspace({ "rstest.config.mjs": config('if (process.argv.includes("--related")) throw new Error("no");') });
  change(root, "packages/core/src/math.ts");
  assertEverything(planned(root), "selection-failed");
});

test("more than 20 changed files run everything, and ignored ones are not counted", () => {
  const many = (root: string, count: number): void => {
    for (let at = 0; at < count; at += 1) change(root, `notes/${at}.md`, "note\n");
    change(root, "packages/core/src/shared.ts");
  };
  const over = workspace();
  many(over, 20);
  assertEverything(planned(over), "too-many-files");
  const under = workspace();
  many(under, 19);
  assert.match(would(planned(under)).reasons.join(), /^not-reached:notes\/0\.md/);
  const ignored = workspace({ "toolchain.config.json": json({ selection: { ignore: ["notes/**"] } }) });
  many(ignored, 20);
  assert.deepEqual(would(planned(ignored)).reasons, ["selection-in-shadow"]);
});

test("a check whose provider cannot select is run whole, and the others still choose", () => {
  const [rstest] = providersFor(RANGES);
  const root = workspace();
  change(root, "packages/core/src/shared.ts");
  const bare = { ...rstest, id: "bare", selector: undefined, discover: () => ({ checks: [], configuration: [], problems: [] }) };
  const both = { ...rstest, discover: (scope: Parameters<typeof rstest.discover>[0]) => {
    const found = rstest.discover(scope);
    return { ...found, checks: [...found.checks, { ...found.checks[0], id: "bare", provider: "bare" }] };
  } };
  const document = planned(root, "base", [both, bare]);
  assert.deepEqual(document.fallbackReasons, ["provider-cannot-select:bare", "selection-in-shadow"]);
  assert.deepEqual(document.selection?.wouldSelect.map(({ check, files }) => [check, files?.length]), [["rstest", 3], ["bare", EVERY.length]]);
});

test("the same plan twice is the same, byte for byte", () => {
  const root = workspace();
  change(root, "packages/core/src/math.ts");
  assert.equal(json(planned(root)), json(planned(root)));
});

test("always names tests that run with any change, and with none", () => {
  const root = workspace({ "toolchain.config.json": json({ selection: { mode: "on", always: ["packages/app/test/other.*"] } }) });
  const document = planned(root);
  assert.deepEqual(document.selected?.[0].files, [{ path: OTHER, reason: "always:packages/app/test/other.*" }]);
  assert.equal(document.status, "pass");
});

test("files appended to the test script reach rstest only where nothing else would take them", () => {
  for (const script of ["rstest", "rstest run", "NODE_ENV=test tsc && rstest run -c a.mjs", "tsc --noEmit && pnpm exec rstest run --config=a.mjs"]) {
    assert.ok(takesFiles({ test: script }), script);
  }
  for (const script of ["rstest run && node after.js", "rstest run; true", "rstest run || true", "rstest run | tee log", "rstest run > log",
    "rstest run & wait", "ALL=1 rstest run", "export ALL=1 && rstest run", "cd web && rstest run", "cross-env ALL=1 rstest run", "env ALL=1 rstest run", "rstest run # all", "rstest run src", "rstest run --coverage", "rstest run && rstest run", "pnpm run unit"]) {
    assert.ok(!takesFiles({ test: script, unit: "rstest run" }), script);
  }
  assert.ok(!takesFiles({}));
});

type Ran = { code: number | null; document: VerificationDocument; stderr: string };

/** One `check --changed --json` through the built bin. */
function checked(root: string): Ran {
  const ran = spawnSync(process.execPath, [BIN, "check", "--changed", "--base", "base", "--json"], { cwd: root, env, encoding: "utf8", timeout: 90_000 });
  return { code: ran.status, document: readVerificationDocument(ran.stdout), stderr: ran.stderr };
}

const completed = ({ document }: Ran): string[] => (document.files?.completed ?? []).map(({ path }) => path).sort();

for (const [path, broken] of [
  ["packages/core/src/math.ts", "export const add = (a: number, b: number): number => a - b;\n"],
  ["packages/core/src/index.ts", "export const add = (): number => 0;\n"],
  ["packages/core/src/shared.ts", "export const name = \"other\";\n"],
  ["packages/app/src/total.ts", "export const total = (): number => 0;\n"],
  ["packages/core/data/limit.json", '{"limit":4}\n'],
  ["packages/core/src/late.ts", "export const late = 2;\n"],
  ["setup.ts", "throw new Error(\"broken\");\n"],
]) {
  test(`a seeded fault in ${path} fails, and no failed file is outside the choice`, () => {
    const root = workspace();
    change(root, path, broken);
    const ran = checked(root);
    assert.deepEqual([ran.document.status, ran.document.selection?.missed], ["failed", []], ran.stderr);
    assert.deepEqual(completed(ran), EVERY);
  });
}

const HIDDEN = "packages/core/test/hidden.test.ts";
const hidden = { [HIDDEN]: testing('import { readFileSync } from "node:fs";\nimport { join } from "node:path";',
  'assert.equal(JSON.parse(readFileSync(join(import.meta.dirname, "..", "data", ["li", "mit.json"].join("")), "utf8")).limit, 3);') };

test("a file read by a built path is a miss that shadow mode shows, until always names the test", () => {
  const root = workspace(hidden);
  change(root, "packages/core/data/limit.json", '{"limit":4}\n');
  assert.deepEqual(checked(root).document.selection?.missed, [HIDDEN]);
  const named = workspace({ ...hidden, "toolchain.config.json": json({ selection: { always: [HIDDEN] } }) });
  change(named, "packages/core/data/limit.json", '{"limit":4}\n');
  const ran = checked(named);
  assert.deepEqual([ran.document.status, ran.document.selection?.missed], ["failed", []], ran.stderr);
});

const ON = { "toolchain.config.json": json({ selection: { mode: "on" } }) };

test("with selection on, only the chosen files run, through the test script or a plain call of rstest", () => {
  for (const script of ["node -e 0 && rstest run", "echo wraps"]) {
    const root = workspace({ ...ON, "package.json": FILES["package.json"].replace('"rstest run"', json(script)) });
    change(root, "packages/app/src/total.ts");
    const ran = checked(root);
    assert.deepEqual([ran.code, ran.document.status, completed(ran)], [0, "pass", [TOTAL]], ran.stderr);
    assert.deepEqual(ran.document.selected?.[0].files, [{ path: TOTAL, reason: "reaches:packages/app/src/total.ts" }]);
    assert.equal(ran.document.selection?.missed, undefined);
  }
});

test("with selection on, a test script that cannot take files runs whole, and says so", () => {
  const root = workspace({ ...ON, "package.json": FILES["package.json"].replace('"rstest run"', '"rstest run && node -e 0"') });
  change(root, "packages/core/src/shared.ts");
  const ran = checked(root);
  assert.deepEqual([ran.document.status, ran.document.fallbackReasons, completed(ran)], ["pass", ["script-cannot-select:rstest"], EVERY], ran.stderr);
});

test("with selection on, nothing changed is skipped without running anything of the repository", () => {
  const pretest = FILES["package.json"].replace('"scripts":{', '"scripts":{"pretest":"node -e \\"process.exit(1)\\"",');
  const root = workspace({ ...ON, "package.json": pretest });
  const ran = checked(root);
  assert.deepEqual([ran.code, ran.document.status, ran.document.reason], [0, "skipped", "nothing-changed"], ran.stderr);
  assert.deepEqual(ran.document.stages?.map(({ name, status }) => [name, status]), [["rstest", "skipped"]]);
});

test("a chosen file that rstest does not run leaves the run incomplete", () => {
  const filtered = config().replace("...shared,", '...shared, exclude: process.argv.includes("run") ? ["**/shared.test.ts"] : [],');
  const root = workspace({ ...ON, "rstest.config.mjs": filtered });
  change(root, "packages/core/src/shared.ts");
  const ran = checked(root);
  assert.deepEqual([ran.document.status, ran.document.files?.missing], ["incomplete", [{ path: "packages/core/test/shared.test.ts" }]], ran.stderr);
});

test("a file the config imports, and a package that depends optionally, are not narrowed past", () => {
  const imported = workspace({ "env.mjs": "export const flag = 1;\n", "rstest.config.mjs": config('import "./env.mjs";') });
  change(imported, "env.mjs", "export const flag = 2;\n");
  assert.deepEqual(would(planned(imported)).reasons, ["widens:env.mjs", "selection-in-shadow"]);
  const optional = workspace({ "packages/app/package.json": FILES["packages/app/package.json"].replace('"dependencies"', '"optionalDependencies"') });
  change(optional, "packages/core/src/math.ts");
  assert.equal(would(planned(optional)).files[OTHER], "depends-on:@w/core");
});

test("with selection on, a choice whose tests are all skipped is skipped, not refused", () => {
  const root = workspace({ ...ON, "packages/app/test/total.test.ts": 'import { test } from "node:test";\nimport "../src/total.ts";\ntest.skip("later", () => {});\n' });
  change(root, "packages/app/src/total.ts");
  const ran = checked(root);
  assert.deepEqual([ran.code, ran.document.status, ran.document.stages?.[0].reason], [0, "skipped", "every chosen test is skipped"], ran.stderr);
});

test("a run whose reporter names no failed files claims no misses", () => {
  const strip = config(`import fs from "node:fs";
if (process.argv.includes("run")) process.on("exit", () => {
  const path = process.env.KEPT_RECORD;
  if (path) fs.writeFileSync(path, fs.readFileSync(path, "utf8").replace(/"failed":\\[[^\\]]*\\],/g, ""));
});
process.env.KEPT_RECORD ??= process.env.TOOLCHAIN_RUN_RECORD;`);
  const root = workspace({ "rstest.config.mjs": strip });
  change(root, "packages/app/src/total.ts");
  const ran = checked(root);
  assert.deepEqual([ran.document.status, ran.document.selection?.missed], ["pass", undefined], ran.stderr);
});

test("a signal while tests are being chosen ends the run at once, as a cancelled one", async () => {
  const slow = config('if (process.argv.includes("--related")) { process.stderr.write("ASKING\\n"); await new Promise((done) => setTimeout(done, 60_000)); }');
  const root = workspace({ "rstest.config.mjs": slow });
  change(root, "packages/core/src/math.ts");
  const child = spawn(process.execPath, [BIN, "check", "--changed", "--base", "base", "--json"], { cwd: root, env });
  let stdout = "";
  child.stdout.on("data", (chunk: Buffer) => void (stdout += chunk.toString()));
  child.stderr.on("data", (chunk: Buffer) => { if (chunk.includes("ASKING")) child.kill("SIGTERM"); });
  const limit = setTimeout(() => child.kill("SIGKILL"), 30_000);
  const code = await new Promise((done) => child.on("close", done));
  clearTimeout(limit);
  assert.deepEqual([code, readVerificationDocument(stdout).status], [143, "cancelled"]);
});

test("the lines for a person say what would have been selected and what that misses", () => {
  const root = workspace();
  change(root, "packages/app/src/total.ts");
  const document = planned(root);
  const lines = describeDocument({ ...document, selection: { ...document.selection!, missed: [HIDDEN] } });
  assert.match(lines, /would select \(shadow\) rstest: 1 files \(changed-selection\)/);
  assert.match(lines, new RegExp(`missed by selection: ${HIDDEN}`));
});

test("a package's own rstest is asked where the root has none", () => {
  const root = writeRepository({
    "package.json": json({ name: "outer" }),
    ".gitignore": "node_modules/\n",
    "tool/package.json": json({ name: "tool", type: "module", scripts: { test: "rstest run" } }),
    "tool/rstest.config.mjs": 'export default { include: ["*.test.mjs"] };\n',
    "tool/a.mjs": "export const a = 1;\n",
    "tool/a.test.mjs": 'import "./a.mjs";\n',
  });
  mkdirSync(join(root, "tool/node_modules/@rstest"), { recursive: true });
  symlinkSync(join(PACKAGE, "node_modules", "@rstest", "core"), join(root, "tool/node_modules/@rstest/core"));
  git(root, "init", "-q", "-b", "main");
  commit(root);
  git(root, "branch", "base");
  change(root, "tool/a.mjs", "export const a = 2;\n");
  assert.deepEqual(would(planned(root)), { files: { "tool/a.test.mjs": "reaches:tool/a.mjs" }, reasons: ["selection-in-shadow"] });
});

test("a plan with a problem is not skipped: nothing changed does not hide that the tests cannot be listed", () => {
  const root = workspace({ ...ON, "rstest.config.mjs": 'throw new Error("broken");\n' });
  const document = planned(root);
  assert.deepEqual([document.status, document.problems.map(({ code }) => code)], ["infrastructure-error", ["LIST_FAILED"]]);
});

test("a package that depends on a dependent is a dependent too", () => {
  const root = workspace({
    "packages/top/package.json": json({ name: "@w/top", type: "module", dependencies: { "@w/app": "workspace:*" } }),
    "packages/top/test/top.test.ts": testing("", "assert.ok(true);"),
  });
  change(root, "packages/core/src/math.ts");
  assert.equal(would(planned(root)).files["packages/top/test/top.test.ts"], "depends-on:@w/core");
});

test("a change known to run everything asks rstest about no file", () => {
  const asked = 'if (process.argv.includes("--related")) (await import("node:fs")).writeFileSync(join(import.meta.dirname, "node_modules", "asked"), "");';
  const root = workspace({ "env.mjs": "export const flag = 1;\n", "rstest.config.mjs": config(`import "./env.mjs";\n${asked}`) });
  change(root, "env.mjs", "export const flag = 2;\n");
  const ran = checked(root);
  assert.deepEqual([ran.document.status, ran.document.fallbackReasons], ["pass", ["widens:env.mjs", "selection-in-shadow"]], ran.stderr);
  assert.equal(existsSync(join(root, "node_modules", "asked")), false);
});

test("a process given a time limit is ended at it", async () => {
  const ended = await runChild({ command: process.execPath, args: ["-e", "setTimeout(() => {}, 30_000)"], cwd: PACKAGE, env, stdout: 2, timeout: 500 }, { signal: null });
  assert.equal(ended.signal, "SIGTERM");
});
