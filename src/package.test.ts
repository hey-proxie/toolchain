/**
 * WHAT THE PACKAGE PROMISES A CONSUMER, read from its own manifest and its own build (ADR 0043, Decisions 3 and 4; a11ign/a11ign#3578).
 * `problemsOf` is the rule, and each case below runs it on a manifest that breaks ONE promise, so a rule that never fires is red here.
 * The files a worker loads by path are built entries because Node refuses to strip types under `node_modules`; `pnpm test` builds
 * first (`pretest`), so the `dist` read at the bottom is the build of this tree.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { ExportTarget } from "./entries.ts";

const PACKAGE = fileURLToPath(new URL("..", import.meta.url));
/** `tsconfig` files are JSONC: whole-line `//` comments are dropped before parsing (the base's header is one, and has no `//` inside a string). */
const readJson = (name: string) => JSON.parse(readFileSync(`${PACKAGE}${name}`, "utf8").replace(/^\s*\/\/.*$/gm, "")) as Record<string, unknown>;

type Manifest = { license?: string; files?: string[]; exports?: Record<string, ExportTarget>; repository?: { url?: string }; version?: string };

const WORKER_LOADED = ["register-node-test-alias", "node-test-shim"];
/** A subpath that repositories adopt by name (a11ign/a11ign#4243, #4210, #4248): the adoption rows look for it, so it must not be renamed away. */
const ADOPTED = ["mjs-ratchet", "layout-check", "js-to-ts"];

/** Everything wrong with a manifest, as sentences: empty is agreement. */
function problemsOf(manifest: Manifest): string[] {
  const problems: string[] = [];
  if (manifest.license !== "Apache-2.0") problems.push(`license is ${manifest.license}, not Apache-2.0`);
  if (manifest.files?.some((file) => file === "src" || file.startsWith("src/"))) problems.push("`files` ships src/, which a published package must not");
  for (const name of WORKER_LOADED) {
    if (manifest.exports?.[`./${name}`] === undefined) problems.push(`exports has no ./${name}, which a worker loads by path`);
  }
  for (const name of ADOPTED) {
    if (manifest.exports?.[`./${name}`] === undefined) problems.push(`exports has no ./${name}, which a repository adopts by name`);
  }
  if (!manifest.repository?.url?.includes("hey-proxie/toolchain")) problems.push("repository is not hey-proxie/toolchain, which npm provenance checks against the trusted publisher");
  return problems;
}

const manifest = readJson("package.json") as Manifest;

/** The subpaths added since the tag below. */
const EXPORTS_SINCE = ["./workflow-check", "./verification", "./schemas/verification.v1.json"];

/** The `exports` keys of the v0.17.4 tag, the last under the old scope: the rename changes the scope and no subpath (HEY-190). */
const EXPORTS_OF_0_17_4 = [
  "./rstest-config",
  "./verdict-reporter",
  "./node-test-shim",
  "./register-node-test-alias",
  "./merge-child-coverage",
  "./entries",
  "./rslib-presets",
  "./mjs-ratchet",
  "./layout-check",
  "./dependabot-config",
  "./dependabot-frozen",
  "./boundary-check",
  "./js-to-ts",
  "./refusal-owners-are-open",
  "./lib/blank-comments",
  "./lib/changed-files",
  "./lib/changed-packages",
  "./lib/ci-changed",
  "./lib/cli-flags",
  "./lib/fixture-symbols",
  "./lib/git-env",
  "./lib/git-sandbox",
  "./lib/isolation-gate",
  "./lib/local-import-closure",
  "./lib/npm-cli-executable",
  "./lib/product-home",
  "./lib/sandbox-exhaustion",
  "./lib/source-text",
  "./lib/test-memory-cap",
  "./lib/tree-wide-guard",
  "./lib/walk-scope",
  "./lib/walk-scope-declaration",
  "./lib/walk-scope-discovery",
  "./lib/worktree-resolution",
  "./tsconfig.base.json",
];

test("the package is @hey-proxie/toolchain, with its repository, homepage and bugs URLs, and the exports of 0.17.4", () => {
  const named = manifest as Manifest & { name?: string; homepage?: string; bugs?: { url?: string } };
  assert.equal(named.name, "@hey-proxie/toolchain");
  assert.equal(named.repository?.url, "git+https://github.com/hey-proxie/toolchain.git");
  assert.equal(named.homepage, "https://github.com/hey-proxie/toolchain#readme");
  assert.equal(named.bugs?.url, "https://github.com/hey-proxie/toolchain/issues");
  assert.deepEqual(Object.keys(manifest.exports ?? {}).filter((subpath) => !EXPORTS_SINCE.includes(subpath)), EXPORTS_OF_0_17_4);
  assert.deepEqual(EXPORTS_SINCE.filter((subpath) => manifest.exports?.[subpath] === undefined), []);
});

test("the real manifest keeps every promise", () => {
  assert.ok(Object.keys(manifest.exports ?? {}).length > 0, "positive control: the manifest exports something, so 'no problems' is not 'nothing was read'");
  assert.deepEqual(problemsOf(manifest), []);
});

test("CONTROL: each promise, broken alone, is named", () => {
  assert.match(problemsOf({ ...manifest, license: "AGPL-3.0-or-later" }).join(), /not Apache-2.0/);
  assert.match(problemsOf({ ...manifest, files: ["dist", "src"] }).join(), /ships src\//);
  const withoutShim = Object.fromEntries(Object.entries(manifest.exports ?? {}).filter(([subpath]) => subpath !== "./node-test-shim"));
  assert.match(problemsOf({ ...manifest, exports: withoutShim }).join(), /no \.\/node-test-shim/);
  const withoutRatchet = Object.fromEntries(Object.entries(manifest.exports ?? {}).filter(([subpath]) => subpath !== "./mjs-ratchet"));
  assert.match(problemsOf({ ...manifest, exports: withoutRatchet }).join(), /no \.\/mjs-ratchet/);
  const withoutLayout = Object.fromEntries(Object.entries(manifest.exports ?? {}).filter(([subpath]) => subpath !== "./layout-check"));
  assert.match(problemsOf({ ...manifest, exports: withoutLayout }).join(), /no \.\/layout-check/);
  assert.match(problemsOf({ ...manifest, repository: { url: "git+https://github.com/hey-proxie/other.git" } }).join(), /not hey-proxie\/toolchain/);
});

test("the package's LICENSE file is the Apache one the manifest names", () => {
  assert.match(readFileSync(`${PACKAGE}LICENSE`, "utf8"), /Apache License\s+Version 2\.0/);
});

test("the shared tsconfig base turns the maps off and carries nothing only a project-references build needs", () => {
  const { compilerOptions } = readJson("tsconfig.base.json") as { compilerOptions: Record<string, unknown> };
  assert.equal(compilerOptions.declarationMap, false);
  assert.equal(compilerOptions.sourceMap, false);
  for (const key of ["composite", "outDir", "rootDir"]) assert.ok(!(key in compilerOptions), `the base carries ${key}`);
  assert.equal(compilerOptions.strict, true, "positive control: the base is the one that was read");
});

test("every exports target that names a built file exists in dist, the types file included", () => {
  const targets = Object.values(manifest.exports ?? {}).flatMap((target) => (typeof target === "string" ? [target] : Object.values(target)));
  const built = targets.filter((target) => target.startsWith("./dist/"));
  assert.ok(built.length >= WORKER_LOADED.length, "positive control: the targets under dist were found");
  assert.deepEqual(built.filter((target) => !existsSync(`${PACKAGE}${target}`)), []);
});

/** The eight names the reader exports, as a consumer's `import` of the subpath sees them: a rename or a dropped export is red here. */
const READER_EXPORTS = [
  "describe", "failures", "findings", "ownersOf", "readIssueState", "refusalsInPackageJson", "refusalsInTree", "refusalsInWorkflow",
];

test("the refusal-owner subpath, imported BY NAME from the build, reads a refusal and asks its owner's state as the reader does", async () => {
  // Imported by the package's own name, so the `exports` map is what resolves it; `pretest` has built `dist`, which the map names.
  const reader = await import("@hey-proxie/toolchain/refusal-owners-are-open");
  assert.deepEqual(Object.keys(reader).sort(), READER_EXPORTS, "the subpath exports the eight names and nothing else");
  const refusal = { file: "package.json", where: 'script "gate:lab-held"', kind: "REFUSED" as const, text: " held by example-org/widget#5179." };
  assert.deepEqual(reader.ownersOf(refusal.text), [{ repo: "example-org/widget", number: 5179 }]);
  const closed = reader.failures(reader.findings([refusal], () => ({ code: "CLOSED", why: "fixture" })));
  assert.equal(closed.length, 1, "positive control: a CLOSED owner fails through the built subpath");
  assert.equal(reader.describe(closed[0]), 'package.json script "gate:lab-held": REFUSED names example-org/widget#5179 as its owner, and example-org/widget#5179 is CLOSED');
  assert.deepEqual(reader.failures(reader.findings([refusal], () => ({ code: "OPEN", why: "fixture" }))), []);
});
