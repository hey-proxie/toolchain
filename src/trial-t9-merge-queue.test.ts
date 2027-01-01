/**
 * TRIAL T9 OF HEY-680, NEVER TO BE MERGED: a test that passes on a pull request and fails in the merge queue, so the queue gets a run that
 * ends at its first failure. The queue must drop the pull request. If it does merge, revert it at once.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

test("trial T9: this fails in the merge queue only", () => {
  assert.notEqual(process.env.GITHUB_EVENT_NAME, "merge_group");
});
