/** The judgments of the gates, with no network and no install: everything that installs runs in `consumer-check`. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BROKEN, checkFiles, misjudged } from "./candidate.ts";
import { runChecks } from "./checks.ts";
import { PACKAGE_NAME, importEverySpecifier, installedDir, newConsumer, npmInstall, type Manifest } from "./consumer.ts";
import { requestedVersion } from "./published.ts";
import { assertNoAncestorNodeModules, cleanEnv, createSandbox } from "./sandbox.ts";
import { differences, listFiles } from "./tarball.ts";

function scratch(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), "gates-"));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(dir, path, ".."), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  return dir;
}

test("a child gets no token, no NODE_PATH and a home and a store of its own", () => {
  const env = cleanEnv({ PATH: "/bin", NODE_PATH: "/x", GH_TOKEN: "t", NPM_TOKEN: "t", HOME: "/home/me", LANG: "C" }, "/s");
  assert.deepEqual(env, { PATH: "/bin", LANG: "C", HOME: "/s/home", TMPDIR: "/s/tmp", npm_config_cache: "/s/npm-cache", npm_config_store_dir: "/s/pnpm-store", pnpm_config_store_dir: "/s/pnpm-store" });
});

test("a node_modules above the consumer is refused by name", () => {
  const dir = scratch({ "node_modules/a.js": "", "inner/consumer/a.js": "" });
  try {
    assert.throws(() => assertNoAncestorNodeModules(join(dir, "inner/consumer")), new RegExp(`not isolated: ${join(dir, "node_modules")}`));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a sandbox refused for a node_modules above it leaves nothing behind", () => {
  const dir = scratch({ "node_modules/a.js": "", "tmp/keep": "" });
  const before = process.env.TMPDIR;
  process.env.TMPDIR = join(dir, "tmp");
  try {
    assert.throws(() => createSandbox(), /not isolated/);
    assert.deepEqual(readdirSync(join(dir, "tmp")), ["keep"]);
  } finally {
    if (before === undefined) delete process.env.TMPDIR;
    else process.env.TMPDIR = before;
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the import check is red when an export ends the process before the rest were imported", () => {
  const sandbox = createSandbox();
  try {
    const consumer = newConsumer(sandbox, "consumer");
    const installed = installedDir(consumer);
    mkdirSync(installed, { recursive: true });
    writeFileSync(join(installed, "package.json"), JSON.stringify({ name: PACKAGE_NAME, type: "module", exports: { "./a": "./a.mjs", "./b": "./b.mjs" } }));
    writeFileSync(join(installed, "a.mjs"), "process.exit(0);\n");
    writeFileSync(join(installed, "b.mjs"), 'import "./absent.mjs";\n');
    assert.throws(() => importEverySpecifier(sandbox, consumer, [`${PACKAGE_NAME}/a`, `${PACKAGE_NAME}/b`]), /not every specifier was imported/);
  } finally {
    sandbox.remove();
  }
});

test("a command that fails throws with what it printed, and the sandbox is removed whole", () => {
  const sandbox = createSandbox();
  try {
    assert.throws(() => sandbox.run(process.execPath, ["-e", "console.error('boom'); process.exit(3)"], { cwd: sandbox.root }), /exited 3:\n.*boom/s);
    assert.equal(sandbox.run(process.execPath, ["-e", "process.stdout.write(process.env.HOME)"], { cwd: sandbox.root }), join(sandbox.root, "home"));
  } finally {
    sandbox.remove();
  }
  assert.throws(() => listFiles(sandbox.root), /ENOENT/);
});

test("a candidate that cannot be installed fails the install, and nothing else is installed in its place", () => {
  const sandbox = createSandbox();
  try {
    const consumer = newConsumer(sandbox, "consumer");
    assert.throws(() => npmInstall(sandbox, consumer, [join(sandbox.root, "no-such.tgz")]), /no-such\.tgz/);
    assert.throws(() => listFiles(join(consumer, "node_modules")), /ENOENT/);
  } finally {
    sandbox.remove();
  }
});

test("every check runs, and each red one is kept under its name", () => {
  const lines: string[] = [];
  const failures = runChecks([
    { name: "one", run: () => assert.fail("broken") },
    { name: "two", run: () => "two: fine" },
  ], (line) => lines.push(line));
  assert.deepEqual(failures, [{ name: "one", message: "broken" }]);
  assert.deepEqual(lines, ["one: FAIL broken", "two: fine"]);
});

test("an installed package that is not the tarball's is said file by file", () => {
  const packed = scratch({ "package.json": "{}", "dist/a.mjs": "a", "dist/b.mjs": "b" });
  const installed = scratch({ "package.json": "{}", "dist/a.mjs": "other", "dist/c.mjs": "c", "node_modules/dep/x.js": "" });
  try {
    assert.deepEqual(differences(packed, installed), [
      "dist/b.mjs is not installed", "dist/c.mjs is installed and not in the tarball", "dist/a.mjs has other bytes than in the tarball",
    ]);
    assert.deepEqual(differences(packed, packed), []);
  } finally {
    rmSync(packed, { recursive: true, force: true });
    rmSync(installed, { recursive: true, force: true });
  }
});

const MANIFEST: Manifest = { name: "p", version: "1.0.0", peerDependencies: {}, exports: { "./a": { types: "./dist/a.d.ts", default: "./dist/a.mjs" } } };
const SHIPPED = ["package.json", "dist/a.d.ts", "dist/a.mjs"];

test("the files check names a missing declaration, and refuses source and source maps", () => {
  assert.match(checkFiles(SHIPPED, MANIFEST), /the 2 paths the manifest promises/);
  assert.throws(() => checkFiles(["dist/a.mjs"], MANIFEST), /missing dist\/a\.d\.ts/);
  assert.throws(() => checkFiles([...SHIPPED, "src/a.ts"], MANIFEST), /ships src\/a\.ts/);
  assert.throws(() => checkFiles([...SHIPPED, "dist/a.mjs.map"], MANIFEST), /ships dist\/a\.mjs\.map/);
});

test("a broken tarball counts only when each expected check is red and names the file", () => {
  const [, declaration] = BROKEN;
  const files = { name: "files", message: "the tarball is missing dist/lib/git-env.d.ts" };
  const types = { name: "declarations", message: "TS7016: '@hey-proxie/toolchain/lib/git-env'" };
  assert.deepEqual(misjudged(declaration, [files, types]), []);
  assert.deepEqual(misjudged(declaration, [files]), ["missing-declaration: the declarations check was not red naming lib/git-env"]);
  assert.equal(misjudged(declaration, [{ name: "files", message: "another file" }, types]).length, 1);
  assert.equal(misjudged(declaration, []).length, 2);
});

test("the published gate takes an exact version or latest, and nothing that leaves the version unsaid", () => {
  assert.equal(requestedVersion("@hey-proxie/toolchain@0.22.0"), "0.22.0");
  assert.equal(requestedVersion("@hey-proxie/toolchain@1.0.0-next.1"), "1.0.0-next.1");
  assert.equal(requestedVersion("@hey-proxie/toolchain@latest"), "latest");
  for (const spec of ["@hey-proxie/toolchain", "@hey-proxie/toolchain@^0.22.0", "@hey-proxie/toolchain@0.22", "other@0.22.0", "./x.tgz"]) {
    assert.throws(() => requestedVersion(spec), /exact version/, spec);
  }
});
