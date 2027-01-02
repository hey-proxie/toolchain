/** The `toolchain` bin over repositories written to disk: one document on stdout, its status and its exit code (HEY-683). */
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Ajv2020 } from "ajv/dist/2020.js";
import { sandboxGitEnv } from "./lib/git-env.ts";
import { main } from "./toolchain-cli.ts";
import { readVerificationDocument, type VerificationDocument } from "./verification.ts";
import { fixture, writeRepository } from "./verification/test-repository.ts";

const PACKAGE = fileURLToPath(new URL("..", import.meta.url));
const validate = new Ajv2020({ strict: false }).compile(JSON.parse(readFileSync(join(PACKAGE, "schemas/verification.v1.json"), "utf8")) as object);

type Answer = { code: number; document: VerificationDocument; stderr: string; stdout: string };

/** One command with `--json`: its stdout is read as exactly one document, which the schema holds. */
function ask(root: string, args: string[], env: Record<string, string> = {}): Answer {
  const out: string[] = [];
  const err: string[] = [];
  // Only a run of the suites answers later, and these commands run none.
  const code = main([...args, "--json"], { log: (line) => out.push(line), error: (line) => err.push(line) }, { cwd: root, env: { PATH: process.env.PATH ?? "", ...env } }) as number;
  assert.equal(out.length, 1, "stdout holds one document");
  const document = readVerificationDocument(out[0]);
  assert.ok(validate(document), JSON.stringify(validate.errors));
  return { code, document, stderr: err.join("\n"), stdout: out[0] };
}

const repository = (name: string, extra: Record<string, string> = {}): string => writeRepository({ ...fixture(name), ...extra });
const codes = ({ problems }: VerificationDocument): string[] => problems.map(({ code }) => code);
const manifest = (scripts: Record<string, string>, more: object = {}): string => JSON.stringify({ name: "widget", scripts, ...more });

test("capabilities describes the rstest check, its cost and prerequisites, and names what check does not run", () => {
  const { code, document } = ask(repository("single"), ["capabilities"]);
  assert.equal(code, 0);
  assert.equal(document.status, "pass");
  assert.equal(document.repository.name, "widget");
  assert.deepEqual(document.checks, [{ id: "rstest", provider: "rstest", scope: ".", config: "rstest.config.mjs", executableConfig: true, cost: { testFilesByName: 2 },
    prerequisites: [{ name: "node", range: ">=22.15.0", found: process.versions.node }, { name: "@rstest/core", range: "^0.12.3", found: "0.12.6" }] }]);
  assert.deepEqual(document.unmanaged, [{ scope: ".", script: "lint" }, { scope: ".", script: "typecheck" }]);
  assert.deepEqual(document.configuration, [{ setting: "rstest.config:.", source: "default-file", value: "rstest.config.mjs" }]);
});

test("a nested package is its own check, and a package kept as a fixture is none", () => {
  const { document } = ask(repository("nested-package"), ["capabilities"]);
  assert.deepEqual(document.checks?.map(({ id, config }) => [id, config]), [["rstest:tools/gadget", "tools/gadget/rstest.gadget.mjs"]]);
  assert.deepEqual(document.configuration.map(({ source, path }) => [source, path]), [["script", "tools/gadget/package.json"]]);
});

test("a website without rstest has no check and is told of no tool it does not need", () => {
  const root = repository("npm-website");
  const capabilities = ask(root, ["capabilities"]);
  assert.deepEqual([capabilities.document.status, capabilities.document.checks], ["pass", []]);
  const doctor = ask(root, ["doctor"]);
  assert.deepEqual([doctor.code, doctor.document.status, doctor.document.problems], [0, "skipped", []]);
  assert.match(doctor.document.reason ?? "", /no check was found/);
  assert.doesNotMatch(capabilities.stdout + doctor.stdout, /rstest|browser|screen/i);
  const plan = ask(root, ["check", "--plan", "--full"]);
  assert.deepEqual([plan.code, plan.document.status, codes(plan.document)], [1, "refused", ["NOTHING_TO_CHECK"]]);
});

test("a mixed-language tree: only the package with rstest is a check", () => {
  const { document } = ask(repository("mixed-language"), ["capabilities"]);
  assert.deepEqual(document.checks?.map(({ scope, config }) => [scope, config]), [["web", null]]);
});

test("two candidate configs are refused, naming both, until the override file picks one", () => {
  const two = { "rstest.config.ts": "export default {};\n" };
  const refused = ask(repository("single", two), ["capabilities"]);
  assert.deepEqual([refused.code, refused.document.status, codes(refused.document)], [1, "refused", ["AMBIGUOUS_CONFIG"]]);
  assert.match(refused.document.problems[0].message, /rstest\.config\.mjs and rstest\.config\.ts/);
  const picked = ask(repository("single", { ...two, "toolchain.config.json": '{"rstest":{".":"rstest.config.ts"}}' }), ["capabilities"]);
  assert.deepEqual([picked.code, picked.document.checks?.[0].config, picked.document.configuration[0].source], [0, "rstest.config.ts", "override"]);
});

test("an override that names no file, or no package, is refused", () => {
  for (const override of ['{"rstest":{".":"absent.mjs"}}', '{"rstest":{"absent":"rstest.config.mjs"}}']) {
    const { document } = ask(repository("single", { "toolchain.config.json": override }), ["capabilities"]);
    assert.deepEqual([document.status, codes(document)], ["refused", ["OVERRIDE_INVALID"]], override);
  }
});

test("the test script's config is the suite's, whatever another script names", () => {
  const package_ = manifest({ test: "rstest run --config=a.mjs", e2e: "rstest run --config b.mjs" });
  const { document } = ask(repository("single", { "package.json": package_, "a.mjs": "", "b.mjs": "" }), ["capabilities"]);
  assert.deepEqual([document.status, document.checks?.[0].config], ["pass", "a.mjs"]);
});

test("a test script that stands for the suite and calls check again is refused, through the scripts it runs", () => {
  const looping = manifest({ test: "rstest run && pnpm run verify", verify: "npm run gate", gate: "toolchain check --full" });
  const refused = ask(repository("single", { "package.json": looping }), ["capabilities"]);
  assert.deepEqual([refused.code, codes(refused.document)], [1, ["SCRIPT_CALLS_ITSELF"]]);
  // With a config to run, a test script that is only `toolchain check` is no loop: check runs rstest, not the script.
  const plain = manifest({ test: "toolchain check --full" }, { devDependencies: { "@rstest/core": "^0.12.3" } });
  assert.equal(ask(repository("single", { "package.json": plain }), ["capabilities"]).document.status, "pass");
});

test("capabilities, doctor and plan run no code of the repository", () => {
  const marker = "ran-the-repository";
  const runs = `require("node:fs").writeFileSync(${JSON.stringify(marker)}, "");\n`;
  const root = repository("single", { "rstest.config.mjs": `import fs from "node:fs"; fs.writeFileSync(${JSON.stringify(marker)}, ""); export default {};\n`, "hook.cjs": runs });
  execFileSync("git", ["init", "-q"], { cwd: root, env: sandboxGitEnv() });
  execFileSync("git", ["config", "core.fsmonitor", `node ${join(root, "hook.cjs")}`], { cwd: root, env: sandboxGitEnv() });
  for (const args of [["capabilities"], ["doctor"], ["check", "--plan", "--changed"]]) ask(root, args);
  assert.equal(existsSync(join(root, marker)), false);
});

test("doctor: a missing rstest and an unsupported one are infrastructure errors with the command that fixes each", () => {
  const absent = writeRepository(Object.fromEntries(Object.entries(fixture("single")).filter(([path]) => !path.startsWith("node_modules/"))));
  mkdirSync(join(absent, "node_modules"));
  const missing = ask(absent, ["doctor"]);
  assert.deepEqual([missing.code, missing.document.status, codes(missing.document)], [2, "infrastructure-error", ["TOOL_MISSING"]]);
  assert.equal(missing.document.problems[0].command, "pnpm add -D @rstest/core@^0.12.3");
  const old = ask(repository("single", { "node_modules/@rstest/core/package.json": '{"version":"1.0.2"}' }), ["doctor"]);
  assert.deepEqual([old.code, codes(old.document)], [2, ["VERSION_UNSUPPORTED"]]);
  assert.equal(ask(repository("single"), ["doctor"]).code, 0);
});

test("a plan of an executable config says the files are not known, and why, unless the config is trusted", () => {
  const { code, document } = ask(repository("single"), ["check", "--plan", "--full"]);
  assert.equal(code, 0);
  assert.deepEqual(document.selected, [{ check: "rstest", files: null, reason: "config-not-trusted" }]);
  assert.deepEqual([document.mode, document.base, document.fallbackReasons], ["full", null, []]);
});

/** The single fixture with this package's rstest, its two tests importing a source each, committed, and one source changed. */
function changedRepository(settings?: object): string {
  const files: Record<string, string> = {
    ...fixture("single"),
    ".gitignore": "node_modules/\n",
    "rstest.config.mjs": "export default { include: ['src/*.test.ts'] };\n",
    "src/a.ts": "export const a = 1;\n",
    "src/b.ts": "export const b = 1;\n",
    "src/a.test.ts": 'import "./a.ts";\n',
    "src/b.test.ts": 'import "./b.ts";\n',
    "notes.md": "",
    ...(settings === undefined ? {} : { "toolchain.config.json": JSON.stringify({ selection: settings }) }),
  };
  delete files["node_modules/@rstest/core/package.json"];
  const root = writeRepository(files);
  linkRstest(root);
  git(root, "init", "-q", "-b", "main");
  git(root, "add", "-A");
  git(root, "commit", "-qm", "all");
  return root;
}

const changedPlan = (root: string, ...more: string[]): Answer => ask(root, ["check", "--plan", "--changed", "--base", "HEAD", ...more]);

test("a changed plan is in shadow mode: everything is selected, beside what would have been", () => {
  const root = changedRepository();
  writeFileSync(join(root, "src/a.ts"), "export const a = 2;\n");
  const { document } = changedPlan(root, "--trust-config");
  assert.deepEqual([document.status, document.fallbackReasons], ["pass", ["selection-in-shadow"]]);
  assert.deepEqual(document.selected?.[0].files?.map(({ path }) => path), ["src/a.test.ts", "src/b.test.ts"]);
  assert.deepEqual(document.selection?.wouldSelect, [{ check: "rstest", reason: "changed-selection", files: [{ path: "src/a.test.ts", reason: "reaches:src/a.ts" }] }]);
  assert.equal(document.selection?.mergeBase?.length, 40);
});

test("with selection on, the choice is what is selected", () => {
  const root = changedRepository({ mode: "on" });
  writeFileSync(join(root, "src/a.ts"), "export const a = 2;\n");
  const { document } = changedPlan(root, "--trust-config");
  assert.deepEqual([document.fallbackReasons, document.selected?.[0].files], [[], [{ path: "src/a.test.ts", reason: "reaches:src/a.ts" }]]);
});

test("with selection on, nothing changed and nothing but ignored files are skipped, each with its reason", () => {
  const root = changedRepository({ mode: "on", ignore: ["*.md"] });
  const unchanged = changedPlan(root, "--trust-config");
  assert.deepEqual([unchanged.code, unchanged.document.status, unchanged.document.reason], [0, "skipped", "nothing-changed"]);
  writeFileSync(join(root, "notes.md"), "more\n");
  const ignored = changedPlan(root, "--trust-config").document;
  assert.deepEqual([ignored.status, ignored.reason, ignored.selected?.[0].files], ["skipped", "no-test-selected", []]);
  assert.deepEqual(ignored.exclusions, [{ path: "notes.md", reason: "ignored-by:*.md" }]);
});

test("a changed plan of an untrusted config chooses nothing and asks rstest nothing", () => {
  const root = changedRepository({ mode: "on" });
  writeFileSync(join(root, "rstest.config.mjs"), "throw new Error('ran');\n");
  const { document, stderr } = changedPlan(root);
  assert.deepEqual([document.status, document.fallbackReasons, document.selected?.[0].files, document.selection], ["pass", ["config-not-trusted"], null, undefined]);
  assert.equal(stderr, "");
});

test("a wrong selection setting is refused, naming what is wrong", () => {
  for (const [settings, wrong] of [[[], /is not an object/], [null, /is not an object/], ["on", /is not an object/], [{ mod: "on" }, /unknown key mod/],
    [{ mode: "off" }, /"mode"/], [{ always: "src" }, /"always"/], [{ ignore: [1] }, /"ignore"/]] as const) {
    const { document } = ask(repository("single", { "toolchain.config.json": JSON.stringify({ selection: settings }) }), ["capabilities"]);
    assert.deepEqual([document.status, codes(document)], ["refused", ["OVERRIDE_INVALID"]], JSON.stringify(settings));
    assert.match(document.problems[0].message, wrong);
  }
});

test("a base that is no commit is refused, and its config is not run", () => {
  const root = repository("single", { "rstest.config.mjs": "throw new Error('ran');\n" });
  const { code, document } = ask(root, ["check", "--plan", "--changed", "--base", "origin/absent", "--trust-config"]);
  assert.deepEqual([code, codes(document), document.selected?.[0].files], [1, ["BASE_NOT_FOUND"], null]);
});

/** This package's own rstest, linked into the fixture, so that the list is rstest's. */
function linkRstest(root: string): void {
  mkdirSync(join(root, "node_modules/@rstest"), { recursive: true });
  symlinkSync(realpathSync(join(PACKAGE, "node_modules/@rstest/core")), join(root, "node_modules/@rstest/core"));
}

test("--trust-config asks rstest for the files, and what the config prints stays off stdout", () => {
  const files = { ...fixture("single"), "rstest.config.mjs": "console.log('from the config');\nexport default { include: ['src/a.test.ts'] };\n" };
  delete (files as Record<string, string>)["node_modules/@rstest/core/package.json"];
  const root = writeRepository(files);
  linkRstest(root);
  const bin = join(PACKAGE, "dist/toolchain-cli.mjs");
  const ran = spawnSync(process.execPath, [bin, "check", "--plan", "--full", "--trust-config", "--json"], { cwd: root, encoding: "utf8" });
  assert.equal(ran.status, 0, ran.stderr);
  const document = readVerificationDocument(ran.stdout);
  assert.deepEqual(document.selected, [{ check: "rstest", reason: "full-run", files: [{ path: "src/a.test.ts", reason: "full-run" }] }]);
  assert.match(ran.stderr, /from the config/);
});

test("--trust-config: a config that lists no file is refused, and one that does not load is an infrastructure error", () => {
  for (const [config, expected] of [["export default { include: ['none/*.test.ts'] };\n", "NOTHING_TO_CHECK"], ["throw new Error('broken');\n", "LIST_FAILED"]]) {
    const files: Record<string, string> = { ...fixture("single"), "rstest.config.mjs": config };
    delete files["node_modules/@rstest/core/package.json"];
    const root = writeRepository(files);
    linkRstest(root);
    assert.deepEqual(codes(ask(root, ["check", "--plan", "--full", "--trust-config"]).document), [expected]);
  }
});

test("a repository that cannot be read is one document, an infrastructure error that names the file relative to it", () => {
  const root = repository("single", { "package.json": "{" });
  const { code, document, stdout } = ask(root, ["capabilities"]);
  assert.deepEqual([code, document.status, codes(document)], [2, "infrastructure-error", ["UNREADABLE_REPOSITORY"]]);
  assert.match(document.problems[0].message, /^cannot read package\.json/);
  assert.ok(!stdout.includes(root), "no absolute path of the repository");
});

test("a secret of the environment never appears in the document", () => {
  const root = repository("single", { "package.json": manifest({ test: "rstest run --config s3cr3t-value.mjs" }), "s3cr3t-value.mjs": "" });
  const { stdout } = ask(root, ["capabilities"], { NPM_TOKEN: "s3cr3t-value" });
  assert.doesNotMatch(stdout, /s3cr3t-value/);
  assert.match(stdout, /<NPM_TOKEN>\.mjs/);
});

test("a wrong command line of a known command is a document with code USAGE and exit 2", () => {
  const root = repository("single");
  for (const args of [["check", "--plan"], ["check", "--plan", "--full", "--changed"], ["check", "--full", "--changed"], ["check", "--plan", "--full", "--base", "main"],
    ["capabilities", "--full"], ["doctor", "--nope"], ["doctor", "--root"]]) {
    const { code, document, stderr } = ask(root, args);
    assert.deepEqual([code, document.status], [2, "infrastructure-error"], args.join(" "));
    assert.ok(codes(document).every((one) => one === "USAGE"), args.join(" "));
    assert.match(stderr, /usage: toolchain/);
  }
});

test("an unknown command writes nothing to stdout and exits 2", () => {
  const out: string[] = [];
  assert.equal(main(["verify", "--json"], { log: (line) => out.push(line), error: () => {} }), 2);
  assert.deepEqual(out, []);
});

test("without --json the answer is lines for a person, and --root names the repository", () => {
  const root = repository("single");
  writeFileSync(join(root, "extra"), "");
  const out: string[] = [];
  assert.equal(main(["capabilities", "--root", root], { log: (line) => out.push(line), error: () => {} }), 0);
  assert.match(out.join(), /^toolchain capabilities: pass\n {2}check rstest: rstest\.config\.mjs, 2 test files by name\n {2}not run by check: the "lint" script of \./);
});

test("a call with no --config beside a named one is a second suite: refused, naming both", () => {
  const package_ = manifest({ test: "rstest && rstest -c e2e.mjs" });
  const { document } = ask(repository("single", { "package.json": package_, "e2e.mjs": "" }), ["capabilities"]);
  assert.deepEqual([document.status, codes(document)], ["refused", ["AMBIGUOUS_CONFIG"]]);
  assert.match(document.problems[0].message, /e2e\.mjs and rstest\.config\.mjs/);
});

test("another suite's script is named as not run: test:e2e, and the test script of a package with no check", () => {
  const more = { "package.json": manifest({ test: "rstest", "test:e2e": "rstest -c e2e.mjs" }), "web/package.json": manifest({ test: "jest" }) };
  const { document } = ask(repository("single", more), ["capabilities"]);
  assert.deepEqual(document.unmanaged, [{ scope: ".", script: "test:e2e" }, { scope: "web", script: "test" }]);
});

test("a script's --config that is not there is refused", () => {
  const { code, document } = ask(repository("single", { "package.json": manifest({ test: "rstest -c config/nope.mjs" }) }), ["doctor"]);
  assert.deepEqual([code, codes(document)], [1, ["CONFIG_MISSING"]]);
});

test("a copy of the repository that git ignores is no check", () => {
  const root = repository("single", { ".gitignore": "copies/\nnode_modules/\n", "copies/one/package.json": manifest({ test: "rstest" }) });
  execFileSync("git", ["init", "-q"], { cwd: root, env: sandboxGitEnv() });
  assert.deepEqual(ask(root, ["capabilities"]).document.checks?.map(({ scope }) => scope), ["."]);
});

test("a nested manifest that is no JSON is left out and said, and one of a workspace is an error", () => {
  const template = { "templates/app/package.json": '{ "name": {{name}} }' };
  const { code, document } = ask(repository("single", template), ["capabilities"]);
  assert.deepEqual([code, document.checks?.length, document.exclusions], [0, 1, [{ path: "templates/app/package.json", reason: "unreadable-manifest" }]]);
  const member = ask(repository("single", { ...template, "pnpm-workspace.yaml": "packages: ['templates/*']\n" }), ["capabilities"]);
  assert.deepEqual(codes(member.document), ["UNREADABLE_REPOSITORY"]);
});

test("a file that a root config with projects and a member's own check both list is planned once", () => {
  const files: Record<string, string> = {
    "package.json": manifest({ test: "rstest" }, { workspaces: ["packages/*"] }),
    "rstest.config.mjs": "export default { projects: ['packages/*'] };\n",
    "packages/x/package.json": JSON.stringify({ name: "x", scripts: { test: "rstest" } }),
    "packages/x/rstest.config.mjs": "export default {};\n",
    "packages/x/a.test.js": "",
  };
  const root = writeRepository(files);
  linkRstest(root);
  const { document } = ask(root, ["check", "--plan", "--full", "--trust-config"]);
  assert.deepEqual(document.selected?.map(({ check, files: listed }) => [check, listed?.map(({ path }) => path)]),
    [["rstest", ["packages/x/a.test.js"]], ["rstest:packages/x", []]]);
  assert.deepEqual(document.exclusions, [{ path: "packages/x/a.test.js", reason: "listed-by:rstest" }]);
});

const git = (root: string, ...args: string[]): void => {
  execFileSync("git", ["-c", "user.name=x", "-c", "user.email=x@example.org", ...args], { cwd: root, env: sandboxGitEnv() });
};

test("the repository is said dirty only when the tree has changes", () => {
  const root = repository("single");
  git(root, "init", "-q");
  git(root, "add", "-A");
  git(root, "commit", "-qm", "all");
  assert.equal(ask(root, ["capabilities"]).document.repository.dirty, false);
  writeFileSync(join(root, "new"), "");
  assert.equal(ask(root, ["capabilities"]).document.repository.dirty, true);
});

test("a manifest committed under dist is no package of the repository", () => {
  const root = repository("single", { "dist/package.json": manifest({ test: "rstest" }) });
  git(root, "init", "-q");
  git(root, "add", "-A", "-f");
  assert.deepEqual(ask(root, ["capabilities"]).document.checks?.map(({ scope }) => scope), ["."]);
});

test("a workspace pattern that starts with ! leaves its packages out", () => {
  const suite = manifest({ test: "rstest" });
  const more = { "pnpm-workspace.yaml": "packages: ['packages/*', '!packages/old']\n", "packages/new/package.json": suite, "packages/old/package.json": suite };
  assert.deepEqual(ask(repository("single", more), ["capabilities"]).document.checks?.map(({ scope }) => scope), [".", "packages/new"]);
});

test("a root that only depends on rstest has a check, on rstest's defaults", () => {
  const root = writeRepository({ "package.json": manifest({}, { devDependencies: { "@rstest/core": "^0.12.3" } }) });
  assert.deepEqual(ask(root, ["capabilities"]).document.checks?.map(({ scope, config }) => [scope, config]), [[".", null]]);
});

test("a plan that is already refused does not add that there is nothing to check", () => {
  const { document } = ask(repository("single", { "rstest.config.ts": "export default {};\n" }), ["check", "--plan", "--full"]);
  assert.deepEqual(codes(document), ["AMBIGUOUS_CONFIG"]);
});
