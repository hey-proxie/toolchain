/** The fixture runner, offline: a candidate with no peers in place of the packed tree, and fixtures that go wrong in one way each. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { writeFiles } from "./files.ts";
import { candidateSpecs, readFixtures, runFixture, versionDrift, type Fixture } from "./fixtures.ts";
import { PACKAGE_NAME } from "./consumer.ts";
import { createSandbox, type Sandbox } from "./sandbox.ts";
import type { Candidate } from "./candidate.ts";

const REPOSITORY = fileURLToPath(new URL("../../", import.meta.url));

function candidate(sandbox: Sandbox): Candidate {
  const dir = sandbox.dir("package");
  writeFiles(dir, { "package.json": JSON.stringify({ name: PACKAGE_NAME, version: "9.0.0", peerDependencies: {} }) });
  sandbox.run("npm", ["pack"], { cwd: dir });
  const path = join(dir, "hey-proxie-toolchain-9.0.0.tgz");
  sandbox.run("tar", ["-xzf", path], { cwd: dir });
  return { sandbox, repository: REPOSITORY, tarball: { path, unpacked: join(dir, "package") } };
}

const manifest = (version: string): string => JSON.stringify({ name: "x", private: true, devDependencies: { [PACKAGE_NAME]: version } });

const fixture = (change: Partial<Fixture> = {}): Fixture => ({
  about: "",
  manifests: ["."],
  files: { "package.json": manifest("0.0.1"), "kept.txt": "kept\n" },
  steps: [{ run: ["node", "-e", "console.log('said')"], says: "^said$" }],
  ...change,
});

test("the candidate is installed in place of the declared version, and each way a fixture can be wrong is red", () => {
  const sandbox = createSandbox();
  try {
    const packed = candidate(sandbox);
    let runs = 0;
    const run = (change: Partial<Fixture>) => runFixture(packed, `case-${runs++}`, fixture(change));
    assert.match(run({ unchanged: ["kept.txt"], present: ["package-lock.json"], absent: ["pnpm-lock.yaml"] }), /1 steps as expected/);
    assert.throws(() => run({ steps: [{ run: ["node", "-e", "process.exit(3)"], says: "" }] }), /exited 3, not 0/);
    assert.throws(() => run({ steps: [{ run: ["node", "-e", ""], says: "said" }] }), /did not say \/said\//);
    assert.throws(() => run({ steps: [{ run: ["node", "-e", "require('fs').writeFileSync('kept.txt', 'x')"], says: "" }], unchanged: ["kept.txt"] }), /kept\.txt was changed/);
    assert.throws(() => run({ present: ["absent.txt"] }), /absent\.txt is not there/);
    assert.throws(() => run({ absent: ["kept.txt"] }), /kept\.txt is there/);
    assert.throws(() => run({ files: { "package.json": JSON.stringify({ name: "x" }) } }), /does not declare/);
    assert.throws(() => run({ versionDrift: ["package.json: nothing"] }), /versions that differ/);
    const second = { "package.json": manifest("0.0.1"), "packages/a/package.json": JSON.stringify({ name: "a" }) };
    assert.throws(() => run({ manifests: [".", "packages/a"], files: second }), /packages\/a\/package\.json does not declare/);
  } finally {
    sandbox.remove();
  }
});

test("a manifest on another version than the rest is named by the inventory", () => {
  const sandbox = createSandbox();
  try {
    const files = { "package.json": manifest("1.0.0"), "packages/a/package.json": manifest("1.0.0"), "packages/b/package.json": manifest("0.9.0") };
    assert.deepEqual(versionDrift(sandbox, "mono", files), [`packages/b/package.json: ${PACKAGE_NAME}@0.9.0`]);
  } finally {
    sandbox.remove();
  }
});

test("the candidate's peer ranges are what a fixture installs", () => {
  assert.deepEqual(candidateSpecs("/c.tgz", { peerDependencies: { "@rstest/core": "^1", typescript: "^6 || ^7" } }),
    { "@rstest/core": "^1", typescript: "^6", "@types/node": "^26", [PACKAGE_NAME]: "file:/c.tgz" });
});

test("there is a fixture for each of the six shapes", () => {
  assert.deepEqual(Object.keys(readFixtures()), ["library", "mixed-language", "monorepo", "nested-middleware", "npm-website", "scheduling-host"]);
});
