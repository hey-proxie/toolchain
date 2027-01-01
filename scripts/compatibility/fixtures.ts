/**
 * THE FIXTURE REPOSITORIES (HEY-682): small copies of the shapes the consumers have, each one JSON file of path to text. Each is installed with the
 * candidate in a new folder and runs its own steps. A fixture's manifests declare a released version, as a consumer's do today, and are pointed at
 * the candidate by the same rewrite the real consumers get.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { inventoryOf } from "../consumer-inventory/inventory.ts";
import { collectCheckouts } from "../consumer-inventory/collect.ts";
import type { Candidate } from "./candidate.ts";
import { runChecks, type Failure, type Print } from "./checks.ts";
import { PACKAGE_NAME, assertNoLeak, installedDir, npmInstall, readManifest, type Manifest } from "./consumer.ts";
import { writeFiles } from "./files.ts";
import { declares, readDependencies, rewriteManifest } from "./manifests.ts";
import type { Sandbox } from "./sandbox.ts";
import { differences } from "./tarball.ts";

export const FIXTURES_DIR = fileURLToPath(new URL("./fixtures/", import.meta.url));

export type FixtureStep = { run: string[]; cwd?: string; status?: number; says: string; env?: Record<string, string> };

export type Fixture = {
  about: string;
  /** The folders, from the fixture's root, whose manifests declare the toolchain; the first is where it is installed. */
  manifests: string[];
  files: Record<string, string>;
  /** What the consumer inventory must list as differing from the rest, as `<manifest>: <value>`, before anything is installed. */
  versionDrift?: string[];
  steps: FixtureStep[];
  /** Files the steps must leave as they were written. */
  unchanged?: string[];
  /** Paths that must exist, and must not, after the steps. */
  present?: string[];
  absent?: string[];
};

export function readFixtures(dir: string = FIXTURES_DIR): Record<string, Fixture> {
  const names = readdirSync(dir).filter((file) => file.endsWith(".json")).sort();
  return Object.fromEntries(names.map((file) => [file.slice(0, -".json".length), JSON.parse(readFileSync(join(dir, file), "utf8")) as Fixture]));
}

/** The manifests whose declared version differs from what most of them declare, read by the consumer inventory from a commit of the fixture. */
export function versionDrift(sandbox: Sandbox, name: string, files: Record<string, string>): string[] {
  const checkouts = sandbox.dir(`inventory-${name}`);
  const repository = join(checkouts, name);
  writeFiles(repository, files);
  const git = (...args: string[]): string => sandbox.run("git", ["-c", "user.name=fixture", "-c", "user.email=fixture@example.invalid", ...args], { cwd: repository });
  git("init", "--quiet");
  git("add", "--all");
  git("commit", "--quiet", "--message", "fixture");
  const inventory = inventoryOf(collectCheckouts(checkouts, []), { records: { exceptions: [], constraints: [] }, outOfScope: new Map(), reference: null });
  return inventory.differences.packageVersion.filter((row) => row.subject === "declared range").map((row) => `${row.where}: ${row.value}`);
}

/** What each declared name is installed from: the candidate for the toolchain, and for a peer the range the candidate asks for. */
export function candidateSpecs(tarball: string, manifest: Pick<Manifest, "peerDependencies">): Record<string, string> {
  return { ...manifest.peerDependencies, typescript: "^6", "@types/node": "^26", [PACKAGE_NAME]: `file:${tarball}` };
}

function installFixture({ sandbox, tarball, repository }: Candidate, root: string, fixture: Fixture): void {
  const specs = candidateSpecs(tarball.path, readManifest(tarball.unpacked));
  for (const folder of fixture.manifests) {
    assert.ok(declares(readDependencies(join(root, folder)), PACKAGE_NAME), `${folder}/package.json does not declare ${PACKAGE_NAME}`);
    rewriteManifest(join(root, folder), specs);
  }
  const at = join(root, fixture.manifests[0]);
  npmInstall(sandbox, at, ["--ignore-scripts"]);
  assertNoLeak(sandbox, at, { name: "eslint", repository });
  const other = differences(tarball.unpacked, installedDir(at));
  assert.deepEqual(other, [], `what is installed is not the candidate: ${other.join("; ")}`);
}

function runStep(sandbox: Sandbox, root: string, { fixture, step }: { fixture: Fixture; step: FixtureStep }): void {
  const [bin, ...args] = step.run;
  const binDir = join(root, fixture.manifests[0], "node_modules/.bin");
  const command = bin === "node" ? process.execPath : join(binDir, bin);
  const ran = sandbox.attempt(command, args, { cwd: join(root, step.cwd ?? "."), env: step.env, timeout: 60_000 });
  const said = `\`${step.run.join(" ")}\``;
  assert.equal(ran.status, step.status ?? 0, `${said} exited ${ran.status}, not ${step.status ?? 0}:\n${ran.output}`);
  assert.match(ran.output, new RegExp(step.says, "m"), `${said} did not say /${step.says}/:\n${ran.output}`);
}

function assertLeft(root: string, { files, unchanged = [], present = [], absent = [] }: Fixture): void {
  for (const path of unchanged) assert.equal(readFileSync(join(root, path), "utf8"), files[path], `${path} was changed`);
  for (const path of present) assert.ok(existsSync(join(root, path)), `${path} is not there`);
  for (const path of absent) assert.ok(!existsSync(join(root, path)), `${path} is there`);
}

export function runFixture(candidate: Candidate, name: string, fixture: Fixture): string {
  const { sandbox } = candidate;
  if (fixture.versionDrift !== undefined) {
    assert.deepEqual(versionDrift(sandbox, name, fixture.files), fixture.versionDrift, "the versions that differ are not the ones the fixture has");
  }
  const root = sandbox.dir(`fixture-${name}`);
  writeFiles(root, fixture.files);
  installFixture(candidate, root, fixture);
  for (const step of fixture.steps) runStep(sandbox, root, { fixture, step });
  assertLeft(root, fixture);
  return `fixture ${name}: ${fixture.steps.length} steps as expected with the candidate`;
}

export function runFixtureGate(candidate: Candidate, print: Print = console.log): Failure[] {
  const fixtures = Object.entries(readFixtures());
  assert.ok(fixtures.length > 0, "positive control: there are fixtures");
  return runChecks(fixtures.map(([name, fixture]) => ({ name: `fixture ${name}`, run: () => runFixture(candidate, name, fixture) })), print);
}
