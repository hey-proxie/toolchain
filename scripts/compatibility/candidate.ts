/**
 * THE CANDIDATE GATE (HEY-682): the packed tarball of this tree, installed in a new folder, and everything a consumer can reach in it. It then
 * runs the parts that read what the package ships on two broken copies of the tarball: a gate that has never been red for a fault proves nothing.
 */
import assert from "node:assert/strict";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { promisedPaths } from "../release-pack-contents.ts";
import { binCases, runBins } from "./bins.ts";
import { runChecks, type Check, type Failure, type Print } from "./checks.ts";
import {
  PACKAGE_NAME, assertNoLeak, importEverySpecifier, installedDir, newConsumer, npmInstall, peerSpecs, readManifest, runOneTest, specifiersOf,
  typecheckAsConsumer, type Manifest,
} from "./consumer.ts";
import { runExpectedFailures } from "./failures.ts";
import type { Sandbox } from "./sandbox.ts";
import { differences, listFiles, packBroken, type Tarball } from "./tarball.ts";

export type Candidate = { sandbox: Sandbox; tarball: Tarball; repository: string };
type Installed = { sandbox: Sandbox; consumer: string; tarball: Tarball; manifest: Manifest; repository: string };

/** Every path the manifest promises is there, and no source or source map. */
export function checkFiles(files: string[], manifest: Manifest): string {
  const present = new Set(files);
  const missing = promisedPaths(manifest).filter((path) => !present.has(path));
  assert.deepEqual(missing, [], `the tarball is missing ${missing.join(", ")}`);
  const unwanted = files.filter((file) => file.startsWith("src/") || file.endsWith(".map"));
  assert.deepEqual(unwanted, [], `the tarball ships ${unwanted.join(", ")}`);
  assert.ok(files.some((file) => file.startsWith("dist/") && file.endsWith(".mjs")), "positive control: the tarball lists its built .mjs files");
  return `files: the ${promisedPaths(manifest).length} paths the manifest promises are among ${files.length} packed, with no src/ and no source map`;
}

/** The installed files are the tarball's, byte for byte: the version says nothing, since an unreleased tree and a release can carry the same one. */
function checkLoaded({ consumer, tarball }: Installed): string {
  const found = differences(tarball.unpacked, installedDir(consumer));
  assert.deepEqual(found, [], `what is installed is not the candidate: ${found.join("; ")}`);
  return `loaded: each installed file has the SHA-256 it has in ${tarball.path}`;
}

function checkTsconfigBase({ sandbox, consumer }: Installed): string {
  writeFileSync(join(consumer, "tsconfig.base-check.json"), JSON.stringify({ extends: `${PACKAGE_NAME}/tsconfig.base.json`, include: ["consumer.ts"] }));
  const shown = sandbox.run(process.execPath, [join(consumer, "node_modules/typescript/bin/tsc"), "--showConfig", "-p", "tsconfig.base-check.json"], { cwd: consumer });
  const { strict, erasableSyntaxOnly } = (JSON.parse(shown) as { compilerOptions: Record<string, unknown> }).compilerOptions;
  assert.deepEqual({ strict, erasableSyntaxOnly }, { strict: true, erasableSyntaxOnly: true }, "the tsconfig base was not applied");
  return "config: a tsconfig that extends the package's base gets its options";
}

/** What reads only the shipped files, and so what a broken tarball is judged by. */
function shippedChecks(installed: Installed): Check[] {
  const { sandbox, consumer, manifest } = installed;
  return [
    { name: "files", run: () => checkFiles(listFiles(installedDir(consumer)), readManifest(installed.repository)) },
    { name: "imports", run: () => importEverySpecifier(sandbox, consumer, specifiersOf(manifest)) },
    { name: "declarations", run: () => typecheckAsConsumer(sandbox, consumer, specifiersOf(manifest)) },
  ];
}

function behaviourChecks(installed: Installed): Check[] {
  const { sandbox, consumer, manifest, repository } = installed;
  const expectedDependabot = readFileSync(join(repository, "scripts/compatibility/expected-dependabot.yml"), "utf8");
  return [
    { name: "isolation", run: () => assertNoLeak(sandbox, consumer, { name: "eslint", repository }) },
    { name: "loaded", run: () => checkLoaded(installed) },
    { name: "config", run: () => checkTsconfigBase(installed) },
    { name: "test run", run: () => runOneTest(sandbox, consumer) },
    { name: "bins", run: () => runBins(sandbox, consumer, { bins: Object.keys(manifest.bin ?? {}), cases: binCases({ expectedDependabot }) }) },
    { name: "expected failures", run: () => runExpectedFailures(sandbox, consumer) },
  ];
}

function installTarball({ sandbox, tarball, repository }: Candidate, name: string): Installed {
  const consumer = newConsumer(sandbox, name);
  const manifest = readManifest(tarball.unpacked);
  npmInstall(sandbox, consumer, [tarball.path, ...peerSpecs(manifest)]);
  return { sandbox, consumer, tarball, manifest, repository };
}

/** A broken tarball, the check that must be red for it, and the file that check must name. */
export type Broken = { name: string; damage: (dir: string) => void; red: { check: string; names: string }[] };

export const BROKEN: Broken[] = [
  {
    name: "export-that-does-not-load",
    damage: (dir) => writeFileSync(join(dir, "dist/entries.mjs"), 'import "./no-such-file.mjs";\n'),
    red: [{ check: "imports", names: "dist/entries.mjs" }],
  },
  {
    name: "missing-declaration",
    damage: (dir) => rmSync(join(dir, "dist/lib/git-env.d.ts")),
    red: [{ check: "files", names: "dist/lib/git-env.d.ts" }, { check: "declarations", names: "lib/git-env" }],
  },
];

/** What is wrong with how a broken tarball was judged: each expected check must be red and name the file. */
export function misjudged({ name, red }: Broken, failures: Failure[]): string[] {
  return red
    .filter(({ check, names }) => !failures.some((failure) => failure.name === check && failure.message.includes(names)))
    .map(({ check, names }) => `${name}: the ${check} check was not red naming ${names}`);
}

function checkBrokenTarball(candidate: Candidate, broken: Broken): string {
  const tarball = packBroken(candidate.sandbox, candidate.tarball, broken);
  const installed = installTarball({ ...candidate, tarball }, `consumer-${broken.name}`);
  // Its failures are what is wanted here, so they are not printed as the candidate's.
  const failures = runChecks(shippedChecks(installed), () => {});
  const wrong = misjudged(broken, failures);
  assert.deepEqual(wrong, [], `${wrong.join("; ")}. The checks said: ${failures.map(({ name, message }) => `${name}: ${message}`).join(" | ")}`);
  return `broken tarball ${broken.name}: red as it must be, naming ${broken.red.map(({ names }) => names).join(", ")}`;
}

export function runCandidateGate(candidate: Candidate, print: Print = console.log): Failure[] {
  print(`installing ${candidate.tarball.path}`);
  const installed = installTarball(candidate, "consumer");
  print(`installed ${installed.manifest.name}@${installed.manifest.version}`);
  const broken = BROKEN.map((one) => ({ name: `broken tarball ${one.name}`, run: () => checkBrokenTarball(candidate, one) }));
  return runChecks([...shippedChecks(installed), ...behaviourChecks(installed), ...broken], print);
}
