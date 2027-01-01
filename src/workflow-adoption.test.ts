/**
 * THIS REPOSITORY ADOPTS ITS OWN WORKFLOW CHECK (HEY-680, step 3 of 5): the whole check passes on this tree, reading a called workflow at the
 * commit it is pinned to, as a consumer's run does, and `ci`'s required job holds the check. `workflow-job-limits.test.ts` reads the
 * called workflows from the tree, so it cannot see an old pin; this does.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { checkWorkflowTree, describeProblem, readWorkflowTree } from "./workflow-check.ts";
import { parseWorkflow } from "./workflow-check/workflows.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const tree = readWorkflowTree(root);
const OWN_AT_PIN = /^hey-proxie\/toolchain\/(\.github\/workflows\/[^@]+)@([0-9a-f]{40})$/;

/** A workflow of this repository as it stands at the commit the caller pins, which `ci`'s whole-history checkout holds. */
async function atPin(uses: string): Promise<string> {
  const [, path, sha] = OWN_AT_PIN.exec(uses) ?? assert.fail(`${uses} is not a pinned workflow of this repository`);
  return execFileSync("git", ["show", `${sha}:${path}`], { cwd: root, encoding: "utf8" });
}

test("the whole workflow check passes on this repository, with each called workflow read at its pin", async () => {
  const { problems } = await checkWorkflowTree(tree, atPin);
  assert.deepEqual(problems.map(describeProblem), []);
});

test("each action a workflow uses is at a commit that holds it", () => {
  const used = Object.values(tree).flatMap((text) => [...text.matchAll(/uses: hey-proxie\/toolchain\/(actions\/[^@\s]+)@([0-9a-f]{40})/g)]);
  assert.deepEqual([...new Set(used.map(([, action]) => action))].sort(), ["actions/end-run", "actions/run-verdict"]);
  for (const [, action, sha] of used) execFileSync("git", ["cat-file", "-e", `${sha}:${action}/action.yml`], { cwd: root });
});

test("no run is ended early in the merge queue: every end- job runs on a pull request only", () => {
  const enders = Object.entries(tree).flatMap(([file, text]) => Object.entries(parseWorkflow(file, text).jobs).filter(([id]) => id.startsWith("end-")));
  assert.deepEqual(enders.map(([id]) => id).sort(), ["end-changeset", "end-checks", "end-release-dry-run"]);
  for (const [id, job] of enders) assert.match(String(job.if), /^\$\{\{ github\.event_name == 'pull_request' && !cancelled\(\) /, id);
});

test("the required job of ci.yml waits for a job that runs the workflow check", () => {
  const { jobs } = parseWorkflow(".github/workflows/ci.yml", tree[".github/workflows/ci.yml"]);
  const checking = Object.keys(jobs).filter((id) => jobs[id].steps?.some((step) => (step as { run?: string }).run === "node dist/workflow-check.mjs"));
  assert.deepEqual(checking, ["checks"]);
  assert.ok([jobs.gate.needs].flat().includes("checks"), "gate does not wait for the job that runs the check");
});
