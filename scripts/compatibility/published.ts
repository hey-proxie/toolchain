/**
 * THE PUBLISHED GATE (HEY-682): one version that is on the registry, installed and read only. Its peers, exports and files are read from what got
 * installed, never from this tree, and every line names the version. It says nothing about a candidate that is not published.
 */
import assert from "node:assert/strict";
import { runChecks, type Failure, type Print } from "./checks.ts";
import {
  PACKAGE_NAME, importEverySpecifier, installedDir, newConsumer, npmInstall, peerSpecs, readManifest, runOneTest, specifiersOf, typecheckAsConsumer,
} from "./consumer.ts";
import { checkFiles } from "./candidate.ts";
import type { Sandbox } from "./sandbox.ts";
import { listFiles } from "./tarball.ts";

const EXACT = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;

/** The version asked for in `<name>@<version>`: an exact one or `latest`. A range or a path would not say which version was tested. */
export function requestedVersion(spec: string): string {
  const version = spec.startsWith(`${PACKAGE_NAME}@`) ? spec.slice(PACKAGE_NAME.length + 1) : "";
  assert.ok(version === "latest" || EXACT.test(version), `say ${PACKAGE_NAME}@<exact version> or ${PACKAGE_NAME}@latest, not ${spec}`);
  return version;
}

export function runPublishedGate(sandbox: Sandbox, spec: string, print: Print = console.log): Failure[] {
  const requested = requestedVersion(spec);
  const consumer = newConsumer(sandbox, "consumer");
  const version = requested === "latest" ? sandbox.run("npm", ["view", `${PACKAGE_NAME}@latest`, "version"], { cwd: consumer }).trim() : requested;
  const exact = `${PACKAGE_NAME}@${version}`;
  const named: Print = (line) => print(`published ${exact}: ${line}`);
  named(`installing ${exact}`);
  npmInstall(sandbox, consumer, [exact]);
  const manifest = readManifest(installedDir(consumer));
  npmInstall(sandbox, consumer, [exact, ...peerSpecs(manifest)]);
  assert.equal(manifest.version, version, "the installed version is not the one asked for");
  named(`installed ${manifest.name}@${manifest.version}`);
  return runChecks([
    { name: "files", run: () => checkFiles(listFiles(installedDir(consumer)), manifest) },
    { name: "imports", run: () => importEverySpecifier(sandbox, consumer, specifiersOf(manifest)) },
    { name: "declarations", run: () => typecheckAsConsumer(sandbox, consumer, specifiersOf(manifest)) },
    { name: "test run", run: () => runOneTest(sandbox, consumer) },
  ], named);
}
