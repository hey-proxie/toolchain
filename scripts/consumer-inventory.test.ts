import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { sandboxGitEnv } from "../src/lib/git-env.ts";
import { main } from "./consumer-inventory.ts";
import type { Inventory, RepositoryRecord, Use } from "./consumer-inventory/types.ts";

// THE CONSUMER INVENTORY (HEY-681). Every repository here is written by this file into a temporary folder, from a JSON fixture of path to text.

const FIXTURES = fileURLToPath(new URL("./consumer-inventory/fixtures/", import.meta.url));
const SCRIPT = fileURLToPath(new URL("./consumer-inventory.ts", import.meta.url));
const TSX = fileURLToPath(new URL("../node_modules/.bin/tsx", import.meta.url));

const made: string[] = [];
const scratch = (): string => {
  made.push(mkdtempSync(join(tmpdir(), "consumer-inventory-test-")));
  return made[made.length - 1];
};
const fixture = (name: string): Record<string, string> => JSON.parse(readFileSync(join(FIXTURES, `${name}.json`), "utf8")) as Record<string, string>;
const json = (file: string): unknown => JSON.parse(readFileSync(file, "utf8"));

function put(directory: string, files: Record<string, string>): void {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(directory, path)), { recursive: true });
    writeFileSync(join(directory, path), text);
  }
}

const git = (directory: string, ...args: string[]): string =>
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.org", "-C", directory, ...args], { encoding: "utf8", env: sandboxGitEnv() }).trim();

function repository(directory: string, files: Record<string, string>, origin?: string): string {
  mkdirSync(directory, { recursive: true });
  git(directory, "init", "-q", "-b", "main");
  put(directory, files);
  git(directory, "add", "-A", "-f");
  git(directory, "commit", "-q", "-m", "one");
  if (origin) git(directory, "remote", "add", "origin", origin);
  return git(directory, "rev-parse", "HEAD");
}

const FOUR = ["nested-consumer", "two-lockfiles", "workflow-only", "historical-mention"];

/** The four fixtures as supplied folders, read offline. */
function scan(extra: string[] = [], records?: unknown): { inventory: Inventory; out: string; of: (name: string) => RepositoryRecord } {
  const root = scratch();
  for (const name of FOUR) put(join(root, "in", name), fixture(name));
  const out = join(root, "out");
  if (records) put(out, { "exceptions.json": JSON.stringify(records) });
  const inventory = main(["--checkouts", join(root, "in"), "--out", out, ...extra]);
  return { inventory, out, of: (name) => inventory.repositories.find((found) => found.name === name) as RepositoryRecord };
}

const at = (uses: Use[], kind: Use["kind"]): string[] => uses.filter((use) => use.kind === kind).map((use) => `${use.file}:${use.line}`);

test("a nested manifest is read with its own importer, its range and its resolved version", () => {
  const nested = scan().of("nested-consumer");
  assert.equal(nested.workspaceLayout, "workspace");
  assert.deepEqual(nested.manifests.map((manifest) => [manifest.path, manifest.engines.node ?? null, manifest.toolchain.map((entry) =>
    [entry.range, entry.dependencyKind, entry.resolved?.map((found) => [found.importer, found.version, found.peers])])]), [
    ["package.json", null, [["1.0.0", "devDependencies", [[".", "1.0.0", "(typescript@6.0.3)"]]]]],
    ["packages/nested/package.json", ">=22", [["^0.9.0", "dependencies", [["packages/nested", "0.9.4", null]]]]],
  ]);
  assert.deepEqual(nested.indirectVersions, [{ lockfile: "pnpm-lock.yaml", package: "@example-org/toolchain", version: "0.5.0", via: "@example-org/fleet@2.0.0" }]);
});

test("each use is recorded with its kind, file and line", () => {
  const { uses, useGroups } = scan().of("nested-consumer");
  assert.deepEqual(at(uses, "re-export"), ["packages/nested/src/index.ts:1"]);
  assert.deepEqual(at(uses, "import"), ["packages/nested/rstest.config.ts:1", "packages/nested/src/index.ts:2"]);
  assert.deepEqual(at(uses, "local-wrapper"), ["packages/nested/src/index.ts:1", "packages/nested/src/user.ts:1"]);
  assert.equal(uses.find((use) => use.file === "packages/nested/src/user.ts")?.via, "packages/nested/src/index.ts");
  assert.deepEqual(at(uses, "dist-path"), ["packages/nested/src/index.ts:3"]);
  assert.deepEqual(at(uses, "environment-variable"), ["packages/nested/src/index.ts:4"]);
  assert.deepEqual(at(uses, "name-in-code"), ["packages/nested/src/index.ts:5"]);
  assert.deepEqual(at(uses, "test-asserts-name"), ["packages/nested/src/index.test.ts:1"]);
  assert.deepEqual(at(uses, "tsconfig-extends"), ["packages/nested/tsconfig.json:2"]);
  assert.deepEqual(at(uses, "npm-script"), ["packages/nested/package.json:10"]);
  assert.deepEqual(at(uses, "npx"), ["packages/nested/package.json:11"]);
  assert.deepEqual(at(uses, "verdict-line"), ["scripts/verify.ts:1"]);
  assert.deepEqual(useGroups, ["build-presets", "guard-libraries", "policy-generation", "test-config", "verdict"]);
});

test("two lockfile versions: each importer has its own, a copy asked for by another package is indirect", () => {
  const two = scan().of("two-lockfiles");
  assert.deepEqual(two.manifests.map((manifest) => manifest.toolchain[0].resolved?.map((found) => [found.importer, found.version, found.peers])), [
    [[".", "1.0.0", "(typescript@6.0.3)"]],
    [["tools", "0.8.2", null]],
  ]);
  assert.deepEqual(two.indirectVersions.map((entry) => [entry.version, entry.via]), [["0.8.0", "@example-org/other@3.0.0"]]);
});

test("a repository with workflows and no manifest dependency is read: the call, its pin and inputs, followed local files and the release gate", () => {
  const found = scan().of("workflow-only");
  assert.deepEqual(found.useGroups, ["guard-libraries", "policy-generation"]);
  const release = found.workflows.find((workflow) => workflow.file === ".github/workflows/release.yml");
  assert.deepEqual(release?.triggers, ["push"]);
  assert.equal(release?.origin, "calls-shared");
  assert.deepEqual(release?.jobs.map((job) => [job.id, job.pin, job.needs, job.calls]), [
    ["other", "tag-or-branch", [], [{ path: "example-org/shared/.github/workflows/gate.yml@main", followed: false, reason: "the called repository is not in this scan" }]],
    ["release", "sha", ["setup"], [{ path: "example-org/toolchain/.github/workflows/release-per-merge.yml@0123456789012345678901234567890123456789", followed: false, reason: "the called repository is not in this scan" }]],
    ["setup", null, [], [
      { path: "./.github/actions/missing", followed: false, reason: "no such file in this repository" },
      { path: ".github/actions/prepare/action.yml", followed: true, reason: null },
    ]],
  ]);
  assert.equal(found.workflows.find((workflow) => workflow.file.endsWith("auto-arm.yml"))?.origin, "local-copy");
  assert.deepEqual(found.releaseGates, [{ file: ".github/workflows/release.yml", job: "release", needs: ["setup"], with: { "gate-check": "gate" } }]);
  assert.deepEqual(found.requiredChecksInFiles, [{ file: ".github/rulesets/main.json", contexts: ["gate"] }]);
  assert.deepEqual(found.dependabot, { generated: true, extraConfig: false, updates: [{ ecosystem: "github-actions", directories: ["/"] }] });
  assert.equal(found.branchProtection, "not-read");
});

test("a repository that only calls a shared workflow is in the group workflows-only", () => {
  const root = scratch();
  put(join(root, "in", "only"), { ".github/workflows/ci.yml": "on: push\njobs:\n  c:\n    uses: example-org/toolchain/.github/workflows/changeset-required.yml@main\n" });
  const [only] = main(["--checkouts", join(root, "in"), "--out", join(root, "out")]).repositories;
  assert.deepEqual(only.useGroups, ["workflows-only"]);
  assert.deepEqual(only.rollout, { included: true, reason: "calls a shared workflow" });
});

test("a historical mention is historical, a document is documentation, and neither puts a repository in a group", () => {
  const history = scan().of("historical-mention");
  assert.deepEqual(history.uses.map((use) => [use.file, use.line, use.status]), [
    [".changeset/a.md", 1, "historical"],
    [".github/workflows/ci.yml", 7, "historical"],
    ["CHANGELOG.md", 1, "historical"],
    ["README.md", 1, "documentation"],
    ["docs/adr/0001-toolchain.md", 1, "historical"],
    ["src/a.ts", 1, "historical"],
    ["src/a.ts", 2, "historical"],
  ]);
  assert.deepEqual(history.useGroups, []);
  assert.equal(history.rollout.included, false);
});

test("two offline scans of the same folders write the same bytes", () => {
  const [first, second] = [scan(), scan()];
  for (const file of ["inventory.json", "inventory.md", "revisions.json"]) {
    assert.equal(readFileSync(join(first.out, file), "utf8"), readFileSync(join(second.out, file), "utf8"), file);
  }
});

test("a git checkout is read at its commit: uncommitted work is not in the inventory, and each use links that revision", () => {
  const root = scratch();
  const directory = join(root, "in", "checkout");
  const commit = repository(directory, fixture("nested-consumer"), "https://github.com/example-org/widget.git");
  writeFileSync(join(directory, "README.md"), "@example-org/toolchain, not committed\n");
  const out = join(root, "out");
  const [found] = main(["--checkouts", join(root, "in"), "--out", out]).repositories;
  assert.equal(found.name, "example-org/widget");
  assert.equal(found.commit, commit);
  assert.ok(found.uses.length > 0 && found.uses.every((use) => use.commit === commit));
  assert.equal(found.uses.some((use) => use.file === "README.md"), false);
  assert.match(readFileSync(join(out, "inventory.md"), "utf8"), new RegExp(`https://github.com/example-org/widget/blob/${commit}/[^)]+#L\\d+`));
});

test("a repository the offline scan was not given is absent with a reason, and an archived one stays archived", () => {
  const root = scratch();
  put(join(root, "in", "workflow-only"), fixture("workflow-only"));
  put(root, { "revisions.json": JSON.stringify([{ name: "example-org/gone", state: "read" }, { name: "example-org/old", state: "archived" }, { name: "example-org/locked", state: "inaccessible" }]) });
  const found = main(["--checkouts", join(root, "in"), "--expect", join(root, "revisions.json"), "--out", join(root, "out")]).repositories;
  assert.deepEqual(found.filter((entry) => entry.state !== "read").map((entry) => [entry.name, entry.state, entry.reason]), [
    ["example-org/gone", "absent", "not supplied to the offline scan"],
    ["example-org/locked", "inaccessible", "inaccessible when the expected list was written"],
    ["example-org/old", "archived", "archived when the expected list was written"],
  ]);
});

/** Stubs of `gh` and `curl` that record being started, and a git that may use no network protocol. */
function noNetwork(root: string): NodeJS.ProcessEnv {
  const bin = join(root, "bin");
  put(bin, Object.fromEntries(["gh", "curl"].map((name) => [name, `#!/bin/sh\necho ${name} >> ${root}/started\nexit 1\n`])));
  for (const name of ["gh", "curl"]) chmodSync(join(bin, name), 0o755);
  // A connection over TCP or a name lookup throws; the runner's own local pipe is not the network.
  put(root, { "no-network.cjs": [
    "const net = require('node:net'); const dns = require('node:dns');",
    "const refuse = () => { throw new Error('network'); };",
    "const connect = net.Socket.prototype.connect;",
    "net.Socket.prototype.connect = function (...args) { const first = [args[0]].flat()[0]; if (typeof first === 'number' || first?.port !== undefined) refuse(); return connect.apply(this, args); };",
    "dns.lookup = refuse; globalThis.fetch = refuse;",
  ].join("\n") });
  return { ...sandboxGitEnv(), GH_TOKEN: "", PATH: `${bin}:${process.env.PATH}`, GIT_ALLOW_PROTOCOL: "none" };
}

test("an offline scan needs no token, starts no gh and opens no connection", () => {
  const root = scratch();
  repository(join(root, "in", "checkout"), fixture("workflow-only"), "https://github.com/example-org/widget.git");
  const env = noNetwork(root);
  const run = spawnSync(TSX, [SCRIPT, "--checkouts", join(root, "in"), "--out", join(root, "out")],
    { encoding: "utf8", env: { ...env, NODE_OPTIONS: `--require ${join(root, "no-network.cjs")}` } });
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /1 of 1 repositories read/);
  assert.equal(existsSync(join(root, "started")), false);
});

test("--checkouts beside --org is refused, and so is a run with no source or no --out", () => {
  assert.throws(() => main(["--checkouts", "x", "--org", "example-org", "--out", scratch()]), /reads only what is supplied/);
  assert.throws(() => main(["--out", scratch()]), /give --checkouts/);
  assert.throws(() => main(["--checkouts", "x"]), /give --out/);
});

/** A stand-in for GitHub: `gh` answers from a list, and `https://github.com/` is rewritten to folders here. */
function organisation(root: string): NodeJS.ProcessEnv {
  const listing = [
    ["example-org/app", false, false, false], ["example-org/old", true, true, false], ["example-org/blank", false, true, false],
    ["example-org/secret", false, false, true], ["example-org/lost", false, false, false], ["example-org/zz-throwaway-1", false, false, false],
  ].map(([nameWithOwner, isArchived, isEmpty, isPrivate]) => ({ nameWithOwner, isArchived, isEmpty, isPrivate, defaultBranchRef: isEmpty ? null : { name: "main" } }));
  repository(join(root, "hub", "example-org", "app.git"), fixture("workflow-only"));
  repository(join(root, "hub", "example-org", "zz-throwaway-1.git"), fixture("two-lockfiles"));
  put(root, {
    "bin/gh": `#!/bin/sh\nif [ "$2" = list ]; then cat ${root}/list.json; else echo "not found: $3" >&2; exit 1; fi\n`,
    "list.json": JSON.stringify(listing),
    "home/.gitconfig": `[url "file://${root}/hub/"]\n  insteadOf = https://github.com/\n`,
  });
  chmodSync(join(root, "bin", "gh"), 0o755);
  return { ...sandboxGitEnv(), HOME: join(root, "home"), PATH: `${join(root, "bin")}:${process.env.PATH}` };
}

test("a live scan gives every listed repository one state, and a reason to each that was not read", () => {
  const root = scratch();
  const run = spawnSync(TSX, [SCRIPT, "--org", "example-org", "--also", "other/missing", "--out", join(root, "out")], { encoding: "utf8", env: organisation(root) });
  assert.equal(run.status, 0, run.stderr);
  const found = (json(join(root, "out", "inventory.json")) as Inventory).repositories;
  assert.deepEqual(found.map((entry) => [entry.name, entry.state, entry.commit !== null, entry.manifests.length]), [
    ["example-org/app", "read", true, 1], ["example-org/blank", "empty", false, 0], ["example-org/lost", "inaccessible", false, 0],
    ["example-org/old", "archived", false, 0], ["example-org/secret", "out-of-scope", false, 0], ["example-org/zz-throwaway-1", "out-of-scope", true, 0],
    ["other/missing", "inaccessible", false, 0],
  ]);
  assert.ok(found.filter((entry) => entry.state !== "read").every((entry) => entry.reason && !entry.rollout.included));
  assert.deepEqual((json(join(root, "out", "revisions.json")) as { name: string }[]).map((entry) => entry.name), found.map((entry) => entry.name));
  assert.deepEqual(found.map((entry) => entry.defaultBranch), ["main", null, "main", null, "main", "main", null]);
});

test("an offline scan of the same revisions, given the live scan's list, writes the same bytes", () => {
  const root = scratch();
  const env = organisation(root);
  const live = join(root, "live");
  assert.equal(spawnSync(TSX, [SCRIPT, "--org", "example-org", "--out", live], { encoding: "utf8", env }).status, 0);
  for (const name of ["app", "zz-throwaway-1"]) {
    const directory = join(root, "checkouts", name);
    execFileSync("git", ["clone", "-q", "--depth", "1", `https://github.com/example-org/${name}.git`, directory], { env });
  }
  const offline = join(root, "offline");
  main(["--checkouts", join(root, "checkouts"), "--expect", join(live, "revisions.json"), "--out", offline]);
  for (const file of ["inventory.json", "inventory.md", "revisions.json"]) {
    // The clones here come through a rewritten URL, which is what `origin` records.
    assert.equal(readFileSync(join(offline, file), "utf8"), readFileSync(join(live, file), "utf8"), file);
  }
});

test("an environment variable is one read or set: a template of the same shape in code is not, and neither is a constant", () => {
  const root = scratch();
  put(join(root, "in", "env"), {
    "a.ts": "const TOOLCHAIN_PACKAGE = 'x';\nconst s = `${TOOLCHAIN_PACKAGE}`;\nconst root = process.env[\"TOOLCHAIN_PROJECT_ROOT\"];\n",
    "run.sh": "echo \"$TOOLCHAIN_ALLOW_FOREIGN_RESOLUTION\"\n",
    ".github/workflows/ci.yml": "on: push\nenv:\n  TOOLCHAIN_PROJECT_ROOT: .\n",
  });
  const [env] = main(["--checkouts", join(root, "in"), "--out", join(root, "out")]).repositories;
  assert.deepEqual(env.uses.map((use) => [use.file, use.line, use.kind, use.subpath]), [
    [".github/workflows/ci.yml", 3, "environment-variable", "TOOLCHAIN_PROJECT_ROOT"],
    ["a.ts", 3, "environment-variable", "TOOLCHAIN_PROJECT_ROOT"],
    ["run.sh", 1, "environment-variable", "TOOLCHAIN_ALLOW_FOREIGN_RESOLUTION"],
  ]);
});

test("`uses: ./` is the repository's own root action, and it is followed", () => {
  const root = scratch();
  put(join(root, "in", "self"), {
    "action.yml": "runs:\n  using: composite\n  steps: []\n",
    ".github/workflows/smoke.yml": "on: push\njobs:\n  s:\n    runs-on: x\n    steps:\n      - uses: ./\n",
  });
  const [self] = main(["--checkouts", join(root, "in"), "--out", join(root, "out")]).repositories;
  assert.deepEqual(self.workflows.find((workflow) => workflow.file.endsWith("smoke.yml"))?.jobs[0].calls, [{ path: "action.yml", followed: true, reason: null }]);
});

test("a folder scan follows no symbolic link and reads no file over the limit", () => {
  const root = scratch();
  put(join(root, "outside"), { "package.json": '{"name":"OUTSIDE"}', "secret.md": "@example-org/toolchain\n" });
  put(join(root, "in", "folder"), { "big.md": `${"x".repeat(2 * 1024 * 1024)}\n@example-org/toolchain\n` });
  symlinkSync(join(root, "outside"), join(root, "in", "folder", "link"));
  symlinkSync(join(root, "outside", "secret.md"), join(root, "in", "folder", "secret.md"));
  const [folder] = main(["--checkouts", join(root, "in"), "--out", join(root, "out")]).repositories;
  assert.deepEqual([folder.manifests, folder.uses], [[], []]);
  assert.deepEqual(folder.notRead.map((entry) => entry.file), ["big.md"]);
});

test("a repository the list leaves out is not read, although its checkout was supplied", () => {
  const root = scratch();
  put(join(root, "in", "secret"), { "package.json": '{"name":"internal-name"}' });
  put(root, { "list.json": JSON.stringify([{ name: "secret", state: "out-of-scope", reason: "private" }]) });
  const [secret] = main(["--checkouts", join(root, "in"), "--expect", join(root, "list.json"), "--out", join(root, "out")]).repositories;
  assert.deepEqual([secret.state, secret.reason, secret.manifests], ["out-of-scope", "private", []]);
});

test("a long line costs its length, not its length squared", { timeout: 20_000 }, () => {
  const root = scratch();
  const long = "a".repeat(400_000);
  put(join(root, "in", "long"), {
    "c.yml": `# ${long}\n`,
    "package.json": JSON.stringify({ name: "l", devDependencies: { "@example-org/toolchain": "1.0.0" } }),
    "d.json": `"${"@".repeat(400_000)}\n`,
    "m.ts": 'import "@example-org/toolchain";\n'.repeat(20_000),
  });
  const started = Date.now();
  const [found] = main(["--checkouts", join(root, "in"), "--out", join(root, "out")]).repositories;
  assert.equal(found.uses.length, 20_000);
  // The scan is synchronous, so the test's own timeout cannot stop it.
  assert.ok(Date.now() - started < 20_000, `the scan took ${Date.now() - started} ms`);
});

test("a malformed file is read past: one repository's mistake does not end the scan", () => {
  const root = scratch();
  put(join(root, "in", "bad"), {
    "package.json": "{}",
    "pnpm-workspace.yaml": "a: [\n",
    ".github/workflows/empty.yml": "on: push\njobs:\n  build:\n",
    ".github/workflows/steps.yml": "on: push\njobs:\n  build:\n    steps:\n      -\n      - uses: 3\n",
    ".github/workflows/number.yml": "on: push\njobs:\n  build:\n    uses: 3\n",
    ".github/dependabot.yml": "updates:\n  -\n",
    ".github/rulesets/r.json": '{"rules":{}}',
  });
  const [bad] = main(["--checkouts", join(root, "in"), "--out", join(root, "out")]).repositories;
  assert.deepEqual(bad.workflows.map((workflow) => [workflow.file.split("/").pop(), workflow.jobs.map((job) => job.uses)]),
    [["empty.yml", []], ["number.yml", [null]], ["steps.yml", [null]]]);
  assert.deepEqual([bad.workspaceLayout, bad.dependabot?.updates, bad.requiredChecksInFiles], ["single", [], []]);
});

test("a comment is historical although it says GENERATED, and a header is a generated file", () => {
  const root = scratch();
  put(join(root, "in", "c"), {
    ".github/workflows/header.yml": "# GENERATED by `dependabot-config` (@example-org/toolchain).\non: push\n",
    ".github/workflows/talk.yml": "on: push\njobs:\n  a:\n    steps:\n      # is GENERATED by @example-org/toolchain\n      - run: |\n          // @example-org/toolchain/dist/x.mjs\n",
    "src/x.fixtures/base.yaml": "uses: '@example-org/toolchain'\n",
  });
  const [found] = main(["--checkouts", join(root, "in"), "--out", join(root, "out")]).repositories;
  assert.deepEqual(found.uses.map((use) => [use.file.split("/").pop(), use.line, use.kind, use.status]), [
    ["header.yml", 1, "generated-file", "executed"],
    ["talk.yml", 5, "comment", "historical"],
    ["talk.yml", 7, "comment", "historical"],
    ["base.yaml", 1, "config-text", "fixture"],
  ]);
});

test("code that escapes the name, holds an environment variable's name, or asserts a shared workflow is a use", () => {
  const root = scratch();
  put(join(root, "in", "e"), {
    "a.test.ts": "assert.match(s, /from \"@example-org\\/toolchain\\/rstest-config\"/);\nconst pin = /^o\\/toolchain\\/\\.github\\/workflows\\/release-per-merge\\.yml@/;\n",
    "b.ts": "export const OVERRIDE = \"TOOLCHAIN_ALLOW_FOREIGN_RESOLUTION\";\n",
  });
  const [found] = main(["--checkouts", join(root, "in"), "--out", join(root, "out")]).repositories;
  assert.deepEqual(found.uses.map((use) => [use.file, use.line, use.kind, use.subpath]), [
    ["a.test.ts", 1, "test-asserts-name", "rstest-config"],
    ["a.test.ts", 2, "test-asserts-name", "release-per-merge"],
    ["b.ts", 1, "environment-variable", "TOOLCHAIN_ALLOW_FOREIGN_RESOLUTION"],
  ]);
});

test("a module that hands on what it got from the toolchain is a wrapper, and one that only calls it is not", () => {
  const root = scratch();
  put(join(root, "in", "w"), {
    "base.ts": 'import { defineToolchainConfig } from "@example-org/toolchain/rstest-config";\nexport default defineToolchainConfig();\n',
    "named.ts": 'import d from "@example-org/toolchain";\nexport const config = d;\n',
    "caller.ts": 'import { stripComments } from "@example-org/toolchain/lib/source-text";\nexport function clean(s) { return stripComments(s); }\n',
    "use.ts": 'import a from "./base.ts";\nimport { config } from "./named.ts";\nimport { clean } from "./caller.ts";\n',
  });
  const [found] = main(["--checkouts", join(root, "in"), "--out", join(root, "out")]).repositories;
  assert.deepEqual(found.uses.filter((use) => use.kind === "local-wrapper").map((use) => [use.file, use.line, use.via]),
    [["use.ts", 1, "base.ts"], ["use.ts", 2, "named.ts"]]);
});

test("two checkouts of one repository are refused, since one would silently replace the other", () => {
  const root = scratch();
  for (const name of ["one", "two"]) repository(join(root, "in", name), { "a.md": "x\n" }, "https://github.com/example-org/same.git");
  assert.throws(() => main(["--checkouts", join(root, "in"), "--out", join(root, "out")]), /two checkouts .* are of example-org\/same/);
});

test("a constraint that cites no such line does not hold, a folder has no commit, and a repository without a manifest has that role only", () => {
  const root = scratch();
  put(join(root, "in", "notes"), { "a.md": "one line\n" });
  const cites = (file: string, line: number) => ({ repository: "notes", file, line, contains: "one", constraint: "kept" });
  put(root, { "records.json": JSON.stringify({ constraints: [cites("a.md", 1), cites("a.md", 9), cites("missing.md", 1)] }) });
  const found = main(["--checkouts", join(root, "in"), "--exceptions", join(root, "records.json"), "--out", join(root, "out")]);
  assert.deepEqual(found.constraints.map((entry) => entry.holds), [true, false, false]);
  assert.deepEqual(found.repositories[0].roles, ["no-package-manifest"]);
  assert.doesNotMatch(readFileSync(join(root, "out", "inventory.md"), "utf8"), /undefined/);
});

/** Three consumers: two alike, and one that differs in version, pin and dependency kind. */
function drifted(records?: unknown): Inventory {
  const root = scratch();
  const consumer = (range: string, ref: string, kind = "devDependencies"): Record<string, string> => ({
    "package.json": JSON.stringify({ name: "c", [kind]: { "@example-org/toolchain": range } }),
    ".github/workflows/release.yml": `on: push\njobs:\n  r:\n    uses: example-org/toolchain/.github/workflows/release-per-merge.yml@${ref}\n`,
  });
  put(join(root, "in", "a"), consumer("1.0.0", "aaa"));
  put(join(root, "in", "b"), consumer("1.0.0", "aaa"));
  put(join(root, "in", "c"), consumer("0.9.0", "bbb", "dependencies"));
  if (records) put(join(root, "out"), { "exceptions.json": JSON.stringify(records) });
  return main(["--checkouts", join(root, "in"), "--out", join(root, "out")]);
}

test("version drift, pin drift and configuration differences are three lists, each naming who differs", () => {
  const { differences } = drifted();
  assert.deepEqual(differences.packageVersion.map((row) => [row.repository, row.value, row.common]), [["c", "@example-org/toolchain@0.9.0", "@example-org/toolchain@1.0.0"]]);
  assert.deepEqual(differences.workflowPin.map((row) => [row.repository, row.subject, row.value, row.common]), [["c", "release-per-merge", "bbb", "aaa"]]);
  assert.deepEqual(differences.configuration.map((row) => [row.repository, row.subject, row.value]), [["c", "dependency kind", "dependencies"]]);
  assert.deepEqual(differences.intendedExceptions, []);
});

test("a recorded exception moves a difference into the intended list with its reason, and one with no reason is refused", () => {
  const { differences } = drifted({ exceptions: [{ repository: "c", difference: "workflow-pin", reason: "held for a release" }] });
  assert.deepEqual(differences.workflowPin, []);
  assert.equal(differences.packageVersion.length, 1);
  assert.deepEqual(differences.intendedExceptions.map((row) => [row.repository, row.value, row.reason]), [["c", "bbb", "held for a release"]]);
  assert.throws(() => drifted({ exceptions: [{ repository: "c", difference: "workflow-pin", reason: " " }] }), /has no reason/);
});

test("a constraint holds only while its line says what it quotes, and a recorded repository is out of scope", () => {
  const constraint = { repository: "workflow-only", file: ".github/workflows/release.yml", line: 1, constraint: "c" };
  const { inventory, of } = scan([], {
    constraints: [{ ...constraint, contains: "name: release" }, { ...constraint, contains: "gone", line: 2 }, { ...constraint, repository: "none", contains: "x" }],
    outOfScope: [{ repository: "two-lockfiles", reason: "a sample" }],
  });
  assert.deepEqual(inventory.constraints.map((entry) => entry.holds), [null, true, false]);
  assert.deepEqual([of("two-lockfiles").state, of("two-lockfiles").reason, of("two-lockfiles").manifests.length], ["out-of-scope", "a sample", 0]);
});

test("each difference from the reference snapshot has its cause", () => {
  const root = scratch();
  const commit = repository(join(root, "in", "app"), fixture("nested-consumer"), "https://github.com/example-org/app.git");
  const snapshot = { name: "example-org/app", commit, manifests: { "package.json": "0.1.0" }, workflows: {} };
  put(root, { "reference.json": JSON.stringify({ takenOn: "x", repositories: [snapshot, { name: "example-org/gone", commit: "abc", manifests: {}, workflows: {} }] }) });
  const found = main(["--checkouts", join(root, "in"), "--reference", join(root, "reference.json"), "--out", join(root, "out")]).referenceDifferences;
  assert.deepEqual(found?.map((row) => [row.repository, row.subject, row.reference, row.found, row.cause]), [
    ["example-org/app", "package.json", "0.1.0", "1.0.0", "unexplained: same commit as the snapshot"],
    ["example-org/app", "packages/nested/package.json", "not listed", "^0.9.0", "same commit: the snapshot read only selected files"],
    ["example-org/gone", "repository", "listed", "not in this scan", "not supplied to this scan"],
  ]);
});

test("a repository that moved since the snapshot says so", () => {
  const root = scratch();
  repository(join(root, "in", "app"), fixture("two-lockfiles"), "https://github.com/example-org/app.git");
  const snapshot = { name: "example-org/app", commit: "0000000000", manifests: { "package.json": "0.1.0" }, workflows: {} };
  put(root, { "reference.json": JSON.stringify({ takenOn: "x", repositories: [snapshot] }) });
  const found = main(["--checkouts", join(root, "in"), "--reference", join(root, "reference.json"), "--out", join(root, "out")]).referenceDifferences ?? [];
  assert.match(found.find((row) => row.subject === "package.json")?.cause ?? "", /^the repository moved: 0000000 then/);
  assert.equal(found.find((row) => row.subject === "commit")?.cause, "new commits on the default branch since the snapshot");
});

test("a lockfile that cannot be parsed, one that is not read and no lockfile each say why nothing is resolved", () => {
  const root = scratch();
  const manifest = JSON.stringify({ name: "a", devDependencies: { "@example-org/toolchain": "1.0.0" } });
  put(join(root, "in", "broken"), { "package.json": manifest, "pnpm-lock.yaml": "a: [\n" });
  put(join(root, "in", "none"), { "package.json": manifest });
  put(join(root, "in", "yarn"), { "package.json": manifest, "yarn.lock": "" });
  const found = main(["--checkouts", join(root, "in"), "--out", join(root, "out")]).repositories;
  const reasons = found.map((entry) => entry.manifests[0].toolchain[0].unresolvedReason);
  assert.match(reasons[0] ?? "", /^pnpm-lock.yaml could not be parsed/);
  assert.equal(reasons[1], "no lockfile");
  assert.match(reasons[2] ?? "", /yarn lockfile, which this script does not read/);
  assert.equal(found[0].notRead[0].file, "pnpm-lock.yaml");
});

test.after(() => {
  for (const directory of made) rmSync(directory, { recursive: true, force: true });
});
