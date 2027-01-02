/**
 * THE CLEAN-CONSUMER CHECK (ADR 0043, Decision 4; a11ign/a11ign#3578; HEY-682): what a repository that installs this package actually gets. The
 * parts are in `scripts/compatibility/`.
 *
 * `tsx scripts/clean-consumer.ts` packs THIS tree from a copy with no `dist` and runs three gates on the tarball, each in new folders outside this
 * repository: the README's quick start, the candidate gate (every export, declaration, bin and file, and the failures that must be red) and the
 * fixture repositories. Each runs even when an earlier one is red. `scripts/compatibility/downstream.ts` is the opt-in run on real consumers.
 * `tsx scripts/clean-consumer.ts @hey-proxie/toolchain@<exact version or latest>` smoke-tests a PUBLISHED version instead. It says nothing about a
 * candidate that is not published.
 * Imports of the package are by NAME on purpose: a relative import would resolve inside this repository and prove nothing.
 */
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { runCandidateGate } from "./compatibility/candidate.ts";
import { resultLine, runChecks, type Failure } from "./compatibility/checks.ts";
import { runFixtureGate } from "./compatibility/fixtures.ts";
import { runPublishedGate } from "./compatibility/published.ts";
import { runQuickStart } from "./compatibility/quickstart.ts";
import { createSandbox, type Sandbox } from "./compatibility/sandbox.ts";
import { packCandidate } from "./compatibility/tarball.ts";

const PACKAGE_DIR = fileURLToPath(new URL("../", import.meta.url));

/** One result line for each gate. A tarball that cannot be packed ends the run red before either, and nothing is installed in its place. */
function runLocalGates(sandbox: Sandbox): Failure[] {
  const tarball = packCandidate(sandbox, PACKAGE_DIR);
  const candidate = { sandbox, tarball, repository: PACKAGE_DIR };
  const quickStart = runChecks([{ name: "quick start", run: () => runQuickStart(candidate) }]);
  console.log(resultLine("quick start", quickStart));
  const candidateGate = runChecks([{ name: "candidate", run: () => {
    const failures = runCandidateGate(candidate);
    assert.deepEqual(failures.map(({ name }) => name), [], `red: ${failures.map(({ name }) => name).join(", ")}`);
    return resultLine("candidate", failures);
  } }]);
  const fixtures = runFixtureGate(candidate);
  console.log(resultLine("fixtures", fixtures));
  return [...quickStart, ...candidateGate, ...fixtures];
}

function main(spec: string | undefined): number {
  const sandbox = createSandbox();
  try {
    const failures = spec === undefined ? runLocalGates(sandbox) : runPublishedGate(sandbox, spec);
    console.log(resultLine("clean consumer", failures));
    return failures.length === 0 ? 0 : 1;
  } finally {
    sandbox.remove();
  }
}

process.exitCode = main(process.argv[2]);
