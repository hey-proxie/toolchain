/**
 * EVERY JOB OF EVERY WORKFLOW HERE HAS A TIME LIMIT (HEY-278), judged by the check this package publishes (`workflow-check`, HEY-680): its
 * `limit` and `called-limit` rules, over this tree and over the generated `dependabot-auto.yml`. A limit is about three times the job's usual
 * duration, rounded up to 5 minutes, or more where a job waits or its usual run skips its real work. A new workflow file is covered without an
 * edit here.
 *
 * `release.yml` calls `release-per-merge.yml` at a pinned commit, which is read here as the file stands in this tree, so a limit added there
 * reaches this repository's own releases when that pin moves.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { generateDependabotAuto } from "./dependabot-auto.ts";
import { checkWorkflowTree, describeProblem, readWorkflowTree } from "./workflow-check.ts";

const CI = ".github/workflows/ci.yml";
const real = readWorkflowTree(fileURLToPath(new URL("..", import.meta.url)));
const CALLED_HERE = /^hey-proxie\/toolchain\/(\.github\/workflows\/[^@]+)@[0-9a-f]{40}$/;

const fromThisTree = async (uses: string): Promise<string> => real[CALLED_HERE.exec(uses)?.[1] ?? ""] ?? assert.fail(`${uses} is not a workflow of this tree`);

async function limitProblems(tree: Record<string, string>): Promise<string[]> {
  const { problems, workflowCount } = await checkWorkflowTree(tree, fromThisTree);
  assert.ok(workflowCount > 0, "no workflow was read");
  return problems.filter(({ rule }) => rule === "limit" || rule === "called-limit").map(describeProblem);
}

/** The real tree with the limit of the job `checks` of `ci.yml` written as `line`. */
function withChecksLimit(line: string): Record<string, string> {
  const broken = real[CI].replace("    timeout-minutes: 15\n", line);
  assert.notEqual(broken, real[CI], "ci.yml holds no limit of 15 to break");
  return { ...real, [CI]: broken };
}

test("every job of every workflow has a time limit", async () => {
  assert.ok(Object.keys(real).length > 1, "no workflow was read");
  assert.deepEqual(await limitProblems(real), []);
});

test("every job of the generated dependabot-auto.yml has a time limit, so every repository that writes it gets one", async () => {
  const generated = generateDependabotAuto();
  assert.match(generated, /\n {2}approve:\n[^]*\n {2}withdraw:\n[^]*\n {2}red:\n/);
  assert.deepEqual(await limitProblems({ ".github/workflows/dependabot-auto.yml": generated }), []);
});

test("a job with no limit is named, with its workflow", async () => {
  assert.deepEqual(await limitProblems(withChecksLimit("")), [`[limit] ${CI}: checks: no timeout-minutes, so GitHub lets it run for 6 hours`]);
});

test("a limit that is not a whole number from 1 to 60 is refused", async () => {
  for (const limit of ["0", "360", "1.5", '"15"']) {
    assert.match((await limitProblems(withChecksLimit(`    timeout-minutes: ${limit}\n`))).join("\n"), /^\[limit\] \.github\/workflows\/ci\.yml: checks: timeout-minutes is /, limit);
  }
  assert.deepEqual(await limitProblems(withChecksLimit("    timeout-minutes: 60\n")), []);
});

/** The problems of the real tree when `ci.yml`'s `changeset` calls `uses`, and the workflow it names is `called`. */
async function problemsCalling(uses: string, called: string): Promise<string[]> {
  const ci = real[CI].replace("uses: ./.github/workflows/changeset-required.yml", `uses: ${uses}`);
  assert.notEqual(ci, real[CI], "ci.yml calls no changeset-required.yml to replace");
  const tree = { ...real, [CI]: ci, ".github/workflows/other.yml": called };
  const { problems } = await checkWorkflowTree(tree, async (asked) => (asked === uses ? called : fromThisTree(asked)));
  return problems.filter(({ rule }) => rule === "called-limit").map(describeProblem);
}

test("a job that calls a workflow whose jobs have no limit is refused, in this repository or outside it", async () => {
  const unlimited = "on: workflow_call\njobs:\n  inner:\n    runs-on: x\n";
  for (const uses of ["./.github/workflows/other.yml", "someone/else/.github/workflows/changeset-required.yml@main"]) {
    assert.match((await problemsCalling(uses, unlimited)).join("\n"), /^\[called-limit\] .*: changeset: calls .*: in its job inner: no timeout-minutes/, uses);
  }
});
