import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parse as parseYaml } from "yaml";

const WORKFLOW = fileURLToPath(new URL("../.github/workflows/auto-arm.yml", import.meta.url));

type Pull = { number: number; isDraft: boolean; autoMergeRequest: object | null; labels: { name: string }[] };

const plain = (number: number): Pull => ({ number, isDraft: false, autoMergeRequest: null, labels: [] });

/** The jq program the `arm` job's sweep runs: the here-document in its `run:` step, which is the one place the selection is written. */
function sweepFilter(): string {
  const steps = (parseYaml(readFileSync(WORKFLOW, "utf8")) as { jobs: { arm: { steps: { run?: string }[] } } }).jobs.arm.steps;
  const filter = steps.map((step) => step.run ?? "").join("\n").match(/<<'JQ'\n([\s\S]*?)\nJQ\n/)?.[1];
  assert.ok(filter, "auto-arm.yml's `arm` job must carry its filter as a <<'JQ' here-document");
  return filter;
}

/** The numbers auto-arm.yml would arm out of `pulls` with this hold prefix, by running the workflow's own filter through the real `jq`. */
function armed(pulls: Pull[], prefix = "hold:"): number[] {
  const run = spawnSync("jq", ["-r", "--arg", "prefix", prefix, sweepFilter()], { input: JSON.stringify(pulls), encoding: "utf8" });
  assert.equal(run.status, 0, `jq failed (is it installed?): ${run.error ?? run.stderr}`);
  return run.stdout.split("\n").filter(Boolean).map(Number);
}

test("only the plain pull request is armed: held, draft and already-armed are each skipped", () => {
  const held: Pull = { ...plain(1), labels: [{ name: "hold:ruling" }] };
  const draft: Pull = { ...plain(2), isDraft: true };
  const alreadyArmed: Pull = { ...plain(3), autoMergeRequest: { mergeMethod: "MERGE" } };
  assert.deepEqual(armed([held, draft, alreadyArmed, plain(4)]), [4]);
});

test("the positive control: each pull request alone is armed only when plain, so no skip is vacuous", () => {
  assert.deepEqual(armed([plain(5)]), [5]);
  assert.deepEqual(armed([{ ...plain(6), labels: [{ name: "session:worker-1" }, { name: "dependencies" }] }]), [6], "other labels do not hold");
  assert.deepEqual(armed([]), []);
});

test("hold-label-prefix: a label starting with the caller's prefix holds, and the default prefix then does not", () => {
  const holdsByDefault: Pull = { ...plain(7), labels: [{ name: "hold:ruling" }] };
  const holdsByCallerPrefix: Pull = { ...plain(8), labels: [{ name: "blocked/legal" }] };
  assert.deepEqual(armed([holdsByDefault, holdsByCallerPrefix], "blocked/"), [7], "only the label with the caller's prefix holds");
  assert.deepEqual(armed([holdsByDefault, holdsByCallerPrefix]), [8], "and with the default prefix it is the other way round");
});
