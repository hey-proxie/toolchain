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
    const code = await endRun({ ...ENV, GITHUB_EVENT_PATH: event, "INPUT_LIMIT-MINUTES": "15", "INPUT_JOB-STATUS": "failure", ...env }, world.deps);
    return { code, ...world };
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

const OWN = jobOf({ steps: [{ name: "Run pnpm test", conclusion: "failure" }] });

test("a job that failed names itself and its step, cancels the run and exits 1", async () => {
  const result = await end({ jobs: [OWN] });
  assert.deepEqual(result.posts, ["cancel"]);
  assert.equal(result.code, 1);
  assert.equal(result.lines[0], "::error title=ENDED EARLY::ENDED EARLY: job `checks` failed at step `Run pnpm test` (https://example.test/job/1)");
});

test("a cancelled job that ran for its limit names the limit; one cancelled before it does nothing", async () => {
  const cancelled = { "INPUT_JOB-STATUS": "cancelled" };
  const limit = await end({ jobs: [jobOf({})], elapsed: 15 * 60 - 5 }, cancelled);
  assert.match(limit.said(), /ENDED EARLY: job `checks` hit its limit of 15 minutes/);
  assert.deepEqual([limit.posts, limit.code], [["cancel"], 1]);
  const replaced = await end({ jobs: [jobOf({})], elapsed: 15 * 60 - 60 }, cancelled);
  assert.deepEqual([replaced.posts, replaced.code], [[], 0]);
  assert.doesNotMatch(replaced.said(), /ENDED EARLY/);
});

test("only a pull request or merge queue run is ended", async () => {
  for (const event of ["workflow_dispatch", "schedule", "push", "release"]) {
    const result = await end({ jobs: [OWN] }, { GITHUB_EVENT_NAME: event });
    assert.deepEqual([result.posts, result.code], [[], 0], event);
  }
  assert.deepEqual((await end({ jobs: [OWN] }, { GITHUB_EVENT_NAME: "merge_group" })).posts, ["cancel"]);
});

test("a fork's or Dependabot's run, or a refused cancel, does nothing and does not fail", async () => {
  const fork = await end({ jobs: [OWN] }, {}, { pull_request: { head: { repo: { fork: true } } } });
  const bot = await end({ jobs: [OWN] }, { GITHUB_ACTOR: "dependabot[bot]" });
  for (const result of [fork, bot]) assert.deepEqual([result.posts, result.code, result.said().includes("ENDED EARLY")], [[], 0, false]);
  const refused = await end({ jobs: [OWN], cancel: 403 });
  assert.equal(refused.code, 0);
  assert.match(refused.said(), /refused \(HTTP 403\)/);
});

test("a run another job is already cancelling is marked all the same", async () => {
  assert.equal((await end({ jobs: [OWN], cancel: 409 })).code, 1);
});

test("jobs that cannot be read still end the run for a job that failed", async () => {
  const result = await end({ jobsStatus: 404 });
  assert.deepEqual([result.posts, result.code], [["cancel"], 1]);
});

test("the run is left alone while a must-finish job is unfinished or not listed", async () => {
  const env = { "INPUT_MUST-FINISH": "trace" };
  for (const jobs of [[OWN], [OWN, jobOf({ id: 2, name: "trace (a)", runner_name: "runner-2" })]]) {
    const result = await end({ jobs }, env);
    assert.deepEqual([result.posts, result.code], [[], 1]);
    assert.match(result.said(), /ENDED EARLY[\s\S]*leaving the run to finish trace/);
  }
});

test("a must-finish job that succeeded ends the run for the job that failed earlier, and stays green", async () => {
  const env = { "INPUT_MUST-FINISH": "trace", "INPUT_JOB-STATUS": "success" };
  const trace = jobOf({ id: 2, name: "trace" });
  const failed = jobOf({ id: 3, name: "checks", runner_name: "runner-2", status: "completed", conclusion: "failure", steps: carrying("failure", "Run x") });
  const ended = await end({ jobs: [trace, failed] }, env);
  assert.deepEqual([ended.posts, ended.code], [["cancel"], 0]);
  assert.match(ended.said(), /job `checks` failed earlier/);
  const allowed = { ...failed, steps: [{ name: "Run x", conclusion: "failure" }] };
  assert.deepEqual((await end({ jobs: [trace, allowed] }, env)).posts, [], "a job without the step may fail");
});

test("the job that ends the run for a called workflow names the called job", async () => {
  const called = jobOf({ id: 4, name: "changeset / changeset", runner_name: "runner-9", status: "completed", conclusion: "failure" });
  const result = await end({ jobs: [jobOf({ name: "changeset-failed" }), called] }, { "INPUT_FAILED-JOB": "changeset", "INPUT_JOB-STATUS": "success" });
  assert.match(result.said(), /ENDED EARLY: job `changeset \/ changeset` failed \(https:\/\/example\.test\/job\/4\)/);
  assert.deepEqual([result.posts, result.code], [["cancel"], 1], "it fails, so that it carries the mark the called job cannot");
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
  const env = { "INPUT_JOB-STATUS": "success" };
  assert.deepEqual((await end({ jobs: [jobOf({}), bare] }, env)).posts, []);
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

test("run-verdict adds the step that end-run could not yet see", async () => {
  const cause = done({ conclusion: "cancelled", steps: carrying("failure", "Run pnpm test") });
  const result = await verdict({ jobs: [GATE, cause], log: "T ##[error]ENDED EARLY: job `checks` failed (u)" });
  assert.equal(result.lines[0], "::error title=The job that failed::job `checks` failed (u), failed at step `Run pnpm test`");
});

test("end-run reads the jobs again while the failed step is not recorded yet", async () => {
  let reads = 0;
  const world = github({ jobs: [jobOf({})] });
  const late = (async (url: string, init?: RequestInit) => {
    if (url.includes("/jobs?") && ++reads === 2) return github({ jobs: [OWN] }).deps.fetch(url, init);
    return world.deps.fetch(url, init);
  }) as typeof fetch;
  const directory = mkdtempSync(join(tmpdir(), "end-run-"));
  try {
    const event = join(directory, "event.json");
    writeFileSync(event, "{}");
    await endRun({ ...ENV, GITHUB_EVENT_PATH: event, "INPUT_JOB-STATUS": "failure" }, { ...world.deps, fetch: late });
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
  assert.equal(reads, 2);
  assert.match(world.said(), /failed at step `Run pnpm test`/);
});

test("run-verdict names the step a job failed at, and prints only the last 150 lines", async () => {
  const cause = done({ conclusion: "failure", steps: carrying("success", "Run pnpm test") });
  const log = Array.from({ length: 200 }, (_, at) => `line ${at}`).join("\n");
  const result = await verdict({ jobs: [GATE, cause], log });
  assert.equal(result.code, 1);
  assert.match(result.lines[0], /job `checks` failed at step `Run pnpm test`/);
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
