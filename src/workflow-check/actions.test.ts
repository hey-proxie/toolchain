/**
 * THE TWO ACTIONS, run against a recorded GitHub API: what each one asks, what it cancels, and what it exits.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { run as endRun } from "../../actions/end-run/end-run.ts";
import { run as runVerdict } from "../../actions/run-verdict/run-verdict.ts";

const STARTED = "2027-01-01T10:00:00Z";
const STEP_NAME = `Run hey-proxie/toolchain/actions/end-run@${"a".repeat(40)}`;

type Job = Parameters<typeof jobOf>[0] & { id: number; name: string };
const jobOf = (over: { id?: number; name?: string; status?: string; conclusion?: string | null; steps?: { name: string; conclusion: string | null }[]; runner_name?: string }) => ({
  id: 1, name: "checks", status: "in_progress", conclusion: null as string | null, started_at: STARTED, runner_name: "runner-1",
  steps: [] as { name: string; conclusion: string | null }[], ...over, html_url: `https://example.test/job/${over.id ?? 1}`,
});
const carrying = (conclusion: string, ...failed: string[]) => [...failed.map((name) => ({ name, conclusion: "failure" })), { name: STEP_NAME, conclusion }];

type Api = { jobs?: Job[]; elapsed?: number; cancel?: number; runs?: number[]; log?: string; force?: number; jobsStatus?: number };

function github({ jobs = [], elapsed = 60, cancel = 202, runs = [], log = "", force = 202, jobsStatus = 200 }: Api) {
  const posts: string[] = [];
  const answer = (path: string, method: string): Response => {
    if (method === "POST") {
      posts.push(path.split("/").at(-1) as string);
      return new Response("{}", { status: path.endsWith("force-cancel") ? force : cancel });
    }
    if (path.includes("/jobs?")) {
      const date = new Date(Date.parse(STARTED) + elapsed * 1000).toUTCString();
      return new Response(JSON.stringify({ total_count: jobs.length, jobs }), { status: jobsStatus, headers: { date } });
    }
    if (path.endsWith("/logs")) return new Response(log);
    if (path.includes("/workflows/")) return Response.json({ workflow_runs: runs.map((id) => ({ id })) });
    return Response.json({ workflow_id: 5, head_sha: "abc" });
  };
  const lines: string[] = [];
  const deps = {
    fetch: (async (url: string, init?: RequestInit) => answer(url, init?.method ?? "GET")) as typeof fetch,
    log: (line: string) => lines.push(line),
    sleep: async () => {},
  };
  return { deps, posts, lines, said: () => lines.join("\n") };
}

const ENV = {
  GITHUB_API_URL: "https://api.example.test", GITHUB_REPOSITORY: "o/r", GITHUB_RUN_ID: "100", GITHUB_RUN_ATTEMPT: "1",
  GITHUB_EVENT_NAME: "pull_request", GITHUB_ACTOR: "someone", RUNNER_NAME: "runner-1", GITHUB_JOB: "checks", INPUT_TOKEN: "t",
};

async function end(api: Api, env: Record<string, string> = {}, payload: unknown = {}) {
  const directory = mkdtempSync(join(tmpdir(), "end-run-"));
  try {
    const event = join(directory, "event.json");
    writeFileSync(event, JSON.stringify(payload));
    const world = github(api);
    const code = await endRun({ ...ENV, GITHUB_EVENT_PATH: event, "INPUT_FAILED-JOB": "checks", ...env }, world.deps);
    return { code, ...world };
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

const BROKEN = jobOf({ status: "completed", conclusion: "failure", steps: [{ name: "Run pnpm test", conclusion: "failure" }] });
const ENDER = jobOf({ id: 8, name: "end-checks" });

test("the job that ends the run names the failed job and its step, cancels the run and exits 1", async () => {
  const result = await end({ jobs: [BROKEN, ENDER] });
  assert.deepEqual([result.posts, result.code], [["cancel"], 1]);
  assert.equal(result.lines[0], "::error title=ENDED EARLY::ENDED EARLY: job `checks` failed at step `Run pnpm test` (https://example.test/job/1)");
});

test("a job that reads cancelled, as at its time limit, ends the run too", async () => {
  const result = await end({ jobs: [jobOf({ status: "completed", conclusion: "cancelled" }), ENDER] });
  assert.deepEqual([result.posts, result.code], [["cancel"], 1]);
  assert.match(result.said(), /ENDED EARLY: job `checks` was cancelled before it ended, as at its time limit/);
});

test("the failed leg of a matrix, or the failed job of a called workflow, is the one named", async () => {
  for (const name of ["checks (b)", "checks / inner"]) {
    const passed = jobOf({ id: 2, name: "checks (a)", status: "completed", conclusion: "success" });
    const result = await end({ jobs: [passed, { ...BROKEN, name }] });
    assert.ok(result.said().includes(`job \`${name}\` failed`), result.said());
  }
});

test("only a pull request run is ended, and never one in the merge queue", async () => {
  for (const event of ["merge_group", "workflow_dispatch", "schedule", "push", "release"]) {
    const result = await end({ jobs: [BROKEN] }, { GITHUB_EVENT_NAME: event });
    assert.deepEqual([result.posts, result.code], [[], 0], event);
  }
  assert.deepEqual((await end({ jobs: [BROKEN] }, { GITHUB_EVENT_NAME: "pull_request" })).posts, ["cancel"]);
});

test("a fork's or Dependabot's run, or a refused cancel, does nothing and does not fail", async () => {
  const fork = await end({ jobs: [BROKEN] }, {}, { pull_request: { head: { repo: { fork: true } } } });
  const bot = await end({ jobs: [BROKEN] }, { GITHUB_ACTOR: "dependabot[bot]" });
  for (const result of [fork, bot]) assert.deepEqual([result.posts, result.code, result.said().includes("ENDED EARLY")], [[], 0, false]);
  const refused = await end({ jobs: [BROKEN], cancel: 403 });
  assert.equal(refused.code, 0);
  assert.match(refused.said(), /refused \(HTTP 403\)/);
});

test("a run another job is already cancelling is marked all the same", async () => {
  assert.equal((await end({ jobs: [BROKEN], cancel: 409 })).code, 1);
});

test("jobs that cannot be read still end the run, since this job runs only after a failure", async () => {
  const result = await end({ jobsStatus: 404 });
  assert.deepEqual([result.posts, result.code], [["cancel"], 1]);
});

test("a must-finish job's end job, which runs after a success too, claims no failure when the jobs cannot be read", async () => {
  const result = await end({ jobsStatus: 404 }, { "INPUT_MUST-FINISH": "checks" });
  assert.deepEqual([result.posts, result.code, result.said().includes("ENDED EARLY")], [[], 0, false]);
});

test("a step that names no job to wait for fails and ends nothing", async () => {
  const result = await end({ jobs: [BROKEN] }, { "INPUT_FAILED-JOB": "" });
  assert.deepEqual([result.posts, result.code], [[], 1]);
});

test("the run is left alone while a must-finish job is unfinished or not listed", async () => {
  const env = { "INPUT_MUST-FINISH": "trace" };
  for (const jobs of [[BROKEN], [BROKEN, jobOf({ id: 2, name: "trace (a)" })]]) {
    const result = await end({ jobs }, env);
    assert.deepEqual([result.posts, result.code], [[], 1]);
    assert.match(result.said(), /ENDED EARLY[\s\S]*leaving the run to finish trace/);
  }
});

test("after a must-finish job that succeeded, its end job ends the run for an earlier failure and stays green", async () => {
  const env = { "INPUT_MUST-FINISH": "trace", "INPUT_FAILED-JOB": "trace" };
  const trace = jobOf({ id: 2, name: "trace", status: "completed", conclusion: "success" });
  const marked = jobOf({ id: 3, name: "end-checks", status: "completed", conclusion: "failure", steps: carrying("failure") });
  const ended = await end({ jobs: [trace, BROKEN, marked] }, env);
  assert.deepEqual([ended.posts, ended.code], [["cancel"], 0]);
  assert.match(ended.said(), /job `end-checks` ended the run earlier/);
  const allowed = await end({ jobs: [trace, BROKEN] }, env);
  assert.deepEqual(allowed.posts, [], "a job with no end job may fail");
});

test("the job waited for is read again until it is recorded as completed", async () => {
  let reads = 0;
  const world = github({ jobs: [jobOf({})] });
  const late = (async (url: string, init?: RequestInit) => {
    if (url.includes("/jobs?") && ++reads === 2) return github({ jobs: [BROKEN] }).deps.fetch(url, init);
    return world.deps.fetch(url, init);
  }) as typeof fetch;
  const directory = mkdtempSync(join(tmpdir(), "end-run-"));
  try {
    const event = join(directory, "event.json");
    writeFileSync(event, "{}");
    await endRun({ ...ENV, GITHUB_EVENT_PATH: event, "INPUT_FAILED-JOB": "checks" }, { ...world.deps, fetch: late });
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
  assert.equal(reads, 2);
  assert.match(world.said(), /failed at step `Run pnpm test`/);
});

async function verdict(api: Api) {
  const world = github(api);
  return { code: await runVerdict({ ...ENV, GITHUB_JOB: "gate", RUNNER_NAME: "runner-gate" }, world.deps), ...world };
}

const GATE = jobOf({ id: 9, name: "gate", runner_name: "runner-gate" });
const done = (over: Parameters<typeof jobOf>[0]) => jobOf({ status: "completed", ...over });

test("run-verdict passes when no job was cancelled or failed for, so that the repository's own step decides", async () => {
  const allowed = done({ id: 2, name: "report", conclusion: "failure", steps: [{ name: "Run x", conclusion: "failure" }] });
  const passed = done({ conclusion: "success", steps: carrying("skipped") });
  assert.equal((await verdict({ jobs: [GATE, passed, allowed, done({ id: 3, conclusion: "skipped" })] })).code, 0);
});

test("a job listed with no steps, and a passing job with a step that failed, are no cause", async () => {
  const bare = { ...done({ id: 2, name: "bare", conclusion: "failure" }), steps: undefined };
  const tolerated = done({ id: 3, conclusion: "success", steps: carrying("skipped", "Run optional") });
  assert.equal((await verdict({ jobs: [GATE, bare, tolerated] })).code, 0);
});

test("a request GitHub fails is tried three times in all", async () => {
  for (const [failures, code, tries] of [[2, 0, 3], [9, 1, 3]]) {
    let asked = 0;
    const world = github({ jobs: [GATE] });
    const flaky = (async (url: string, init?: RequestInit) => (++asked <= failures ? new Response("", { status: 503 }) : world.deps.fetch(url, init))) as typeof fetch;
    assert.equal(await runVerdict({ ...ENV, RUNNER_NAME: "runner-gate" }, { ...world.deps, fetch: flaky }), code);
    assert.equal(asked, tries, `${failures} failures`);
  }
});

test("run-verdict names the job a run was ended for, what end-run said, and its log", async () => {
  const cause = done({ conclusion: "cancelled", steps: carrying("failure") });
  const stopped = done({ id: 2, name: "slow", conclusion: "cancelled" });
  const log = "T ##[error]ENDED EARLY: job `checks` hit its limit of 1 minutes (u)\nT ::set-output";
  const result = await verdict({ jobs: [GATE, cause, stopped], log, runs: [101] });
  assert.equal(result.code, 1);
  assert.equal(result.lines[0], "::error title=The job that failed::job `checks` hit its limit of 1 minutes (u)");
  const stop = result.lines.findIndex((line) => line.startsWith("::stop-commands::"));
  assert.ok(stop > 0 && result.lines.indexOf("T ::set-output") > stop, "the log is printed with commands stopped");
  assert.deepEqual(result.posts, []);
});

test("run-verdict finds the job whose end-run step the cancel cut, by what it said (HEY-680)", async () => {
  const ender = done({ id: 2, name: "changeset-failed", conclusion: "cancelled", steps: carrying("cancelled") });
  const said = await verdict({ jobs: [GATE, ender], log: "T ##[error]ENDED EARLY: job `changeset / changeset` failed (u)" });
  assert.equal(said.lines[0], "::error title=The job that failed::job `changeset / changeset` failed (u)");
  assert.deepEqual([said.posts, said.code], [[], 1]);
  const stopped = await verdict({ jobs: [GATE, ender], log: "T ##[error]The operation was canceled." });
  assert.equal(stopped.code, 1);
  assert.match(stopped.said(), /cancelled before they ended: changeset-failed/);
});

test("run-verdict prints the log of the job the run was ended for, not of the job that ended it", async () => {
  const failed = done({ conclusion: "failure", steps: [{ name: "Run pnpm test", conclusion: "failure" }] });
  const ender = done({ id: 2, name: "end-checks", conclusion: "failure", steps: carrying("failure") });
  const logs: Record<string, string> = { "2": "T ##[error]ENDED EARLY: job `checks` failed (https://example.test/job/1)", "1": "AssertionError in checks" };
  const world = github({ jobs: [GATE, failed, ender] });
  const byJob = (async (url: string, init?: RequestInit) => {
    const id = /jobs\/(\d+)\/logs/.exec(url)?.[1];
    return id === undefined ? world.deps.fetch(url, init) : new Response(logs[id]);
  }) as typeof fetch;
  assert.equal(await runVerdict({ ...ENV, RUNNER_NAME: "runner-gate" }, { ...world.deps, fetch: byJob }), 1);
  assert.ok(world.lines.includes("AssertionError in checks"), world.said());
  assert.ok(world.lines.includes("::group::The last 150 lines of checks"));
});

test("run-verdict names the step a job failed at, and prints only the last 150 lines", async () => {
  const cause = done({ conclusion: "failure", steps: carrying("success", "Run pnpm test") });
  const log = Array.from({ length: 200 }, (_, at) => `line ${at}`).join("\n");
  const result = await verdict({ jobs: [GATE, cause], log });
  assert.equal(result.code, 1);
  assert.match(result.lines[0], /job `checks` ended the run/);
  assert.equal(result.lines.filter((line) => /^line \d+$/.test(line)).length, 150);
});

test("a run a newer one took over is force-cancelled, and does not pass", async () => {
  const stopped = done({ conclusion: "cancelled", steps: carrying("success") });
  const replaced = await verdict({ jobs: [GATE, stopped], runs: [99, 100, 101] });
  assert.deepEqual([replaced.posts, replaced.code], [["force-cancel"], 1]);
  const refused = await verdict({ jobs: [GATE, stopped], runs: [101], force: 403 });
  assert.equal(refused.code, 1);
  assert.match(refused.said(), /could not be cancelled \(HTTP 403\)/);
});

test("a cancelled job with no newer run exits 1 and cancels nothing", async () => {
  const result = await verdict({ jobs: [GATE, done({ conclusion: "cancelled" })], runs: [99, 100] });
  assert.deepEqual([result.posts, result.code], [[], 1]);
  assert.match(result.said(), /cancelled before they ended: checks/);
});

test("jobs that cannot be read do not pass", async () => {
  const result = await verdict({ jobsStatus: 403 });
  assert.equal(result.code, 1);
  assert.match(result.said(), /could not read this run/);
});
