import { test } from "node:test";
import assert from "node:assert/strict";
import { report, rowsOf, type Api } from "./early-end-minutes.ts";

const at = (minutes: number): string => new Date(Date.parse("2027-01-01T00:00:00Z") + minutes * 60_000).toISOString();
/** `ran` is the minutes the job ran, or null for one that never started. */
const job = (id: number, name: string, conclusion: string, ran: number | null) => ({
  id, name, conclusion, started_at: at(0), completed_at: at(ran ?? 0), runner_id: ran === null ? null : 1,
  steps: [] as { conclusion: string }[],
});
const withFailedStep = (of: ReturnType<typeof job>) => ({ ...of, steps: [{ conclusion: "failure" }] });
const run = (id: number, event = "pull_request") => ({ id, workflow_id: 5, event, created_at: at(id), html_url: `https://example.test/${id}` });

/** Run 1 was ended early; run 2 was replaced by a newer push; run 3 is a dispatch. The green runs take 10, 20 and 30 minutes. */
const api: Api = (path) => {
  if (path.includes("/workflows/5/")) return { workflow_runs: [run(10), run(11), run(12)] };
  if (path.includes("runs?status=cancelled")) return { workflow_runs: [run(1), run(2), run(3, "workflow_dispatch")] };
  if (path.includes("runs?status=failure")) return { workflow_runs: [] };
  if (path.endsWith("check-runs/101/annotations")) return [{ title: "ENDED EARLY" }];
  if (path.endsWith("/annotations")) return [{ title: null }];
  const id = Number(/runs\/(\d+)\/jobs/.exec(path)?.[1]);
  if (id >= 10) return { jobs: [job(id, "slow", "success", (id - 9) * 10), job(id + 100, "never", "success", 7)] };
  if (id === 2) return { jobs: [withFailedStep(job(201, "checks", "cancelled", 1)), job(202, "slow", "cancelled", 1)] };
  return { jobs: [withFailedStep(job(101, "checks", "cancelled", 2)), job(102, "slow", "cancelled", 5), job(103, "never", "cancelled", null)] };
};

test("only a run with the mark counts: each cancelled job's usual time less the time it ran, and in full when it never started", () => {
  const rows = rowsOf(api, "o/r");
  assert.deepEqual(rows, [{ url: "https://example.test/1", created: at(1), minutes: 15 + 7 }]);
  const cut: Api = (path) => (path.endsWith("runs/1/jobs?per_page=100")
    ? { jobs: [{ ...job(101, "checks", "cancelled", 2), steps: [{ name: "Run o/r/actions/end-run@abc", conclusion: "cancelled" }] }] }
    : api(path));
  assert.deepEqual(rowsOf(cut, "o/r").map(({ url }) => url), ["https://example.test/1"], "an end-run step the cancel cut still carries the mark");
  assert.match(report(rows), /22\.0 min[^]*first 1 ended runs: 22\.0 minutes saved\nall 1 ended runs: 22\.0 minutes saved$/);
});

test("the first 10 are the oldest 10", () => {
  const rows = Array.from({ length: 12 }, (_, n) => ({ url: String(n), created: at(12 - n), minutes: 12 - n }));
  assert.match(report(rows), /first 10 ended runs: 55\.0 minutes saved\nall 12 ended runs: 78\.0 minutes saved/);
});
