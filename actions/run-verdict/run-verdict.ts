/**
 * WHY A RUN WAS ENDED, AND THAT IT CANNOT READ GREEN (HEY-680). The first step of a `gate` that runs with `always()`. The first row that fits:
 *
 *   a job failed, and carries the end-run step   name it, print the end of its log, exit 1
 *   a job was cancelled, and a newer run exists  force-cancel this run, so that `gate` reads `cancelled` and a good head is not held
 *   a job was cancelled                          exit 1
 *   no job was cancelled or failed               exit 0, and the repository's own step decides
 *   the jobs cannot be read                      exit 1
 *
 * No row with a cancelled job ends green: a skipped or passed `gate` over an ended run would let a red change merge.
 *
 * Self-contained: the runner runs this file with `node` and installs nothing.
 */
import { randomUUID } from "node:crypto";
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

const ATTEMPTS = 3;
const LOG_LINES = 150;
const FORCE_CANCEL_WAIT_MS = 60_000;
const END_RUN_STEP = "/actions/end-run@";

export type Env = Record<string, string | undefined>;
export type Deps = { fetch: typeof fetch; log: (line: string) => void; sleep: (ms: number) => Promise<void> };

type Step = { name: string; conclusion: string | null };
type Job = { id: number; name: string; status: string; conclusion: string | null; html_url: string; runner_name: string | null; steps?: Step[] };

const escapeData = (text: string): string => text.replaceAll("%", "%25").replaceAll("\r", "%0D").replaceAll("\n", "%0A");

async function request(env: Env, deps: Deps, path: string, method = "GET"): Promise<Response> {
  const url = `${env.GITHUB_API_URL}/repos/${env.GITHUB_REPOSITORY}/${path}`;
  const headers = { authorization: `Bearer ${(env.INPUT_TOKEN ?? "").trim()}`, accept: "application/vnd.github+json" };
  for (let attempt = 1; ; attempt += 1) {
    try {
      const response = await deps.fetch(url, { method, headers });
      if (response.status < 500 || attempt === ATTEMPTS) return response;
    } catch (cause) {
      if (attempt === ATTEMPTS) throw cause;
    }
    await deps.sleep(attempt * 2000);
  }
}

async function read(env: Env, deps: Deps, path: string): Promise<unknown> {
  const response = await request(env, deps, path);
  if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
  return response.json();
}

async function readJobs(env: Env, deps: Deps): Promise<Job[]> {
  const jobs: Job[] = [];
  for (let page = 1; ; page += 1) {
    const path = `actions/runs/${env.GITHUB_RUN_ID}/attempts/${env.GITHUB_RUN_ATTEMPT}/jobs?per_page=100&page=${page}`;
    const body = (await read(env, deps, path)) as { total_count: number; jobs: Job[] };
    jobs.push(...body.jobs);
    if (jobs.length >= body.total_count || body.jobs.length === 0) return jobs;
  }
}

const failedSteps = (job: Job): Step[] => (job.steps ?? []).filter(({ conclusion }) => conclusion === "failure");
const carriesEndRun = (job: Job): boolean => (job.steps ?? []).some(({ name }) => name.includes(END_RUN_STEP));

/** A job the run was ended for, and not one the cancel stopped or one that is allowed to fail. */
const isCause = (job: Job): boolean =>
  carriesEndRun(job) && (job.conclusion === "failure" || (job.conclusion === "cancelled" && failedSteps(job).length > 0));

async function logOf(env: Env, deps: Deps, job: Job): Promise<string[]> {
  const response = await request(env, deps, `actions/jobs/${job.id}/logs`);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return (await response.text()).trimEnd().split("\n");
}

/** The failed step of the job itself, and not the end-run step that reports it. */
function howItFailed(job: Job): string {
  const own = failedSteps(job).find(({ name }) => !name.includes(END_RUN_STEP));
  return own === undefined ? "was cut before a step failed, as at its time limit" : `failed at step \`${own.name}\``;
}

async function report(env: Env, deps: Deps, job: Job): Promise<void> {
  let lines: string[];
  try {
    lines = await logOf(env, deps, job);
  } catch (cause) {
    lines = [`(its log could not be read: ${cause instanceof Error ? cause.message : String(cause)}; see ${job.html_url})`];
  }
  const said = lines.filter((line) => line.includes("##[error]ENDED EARLY: ")).at(-1)?.split("##[error]ENDED EARLY: ")[1];
  deps.log(`::error title=The run was ended::${escapeData(said ?? `job \`${job.name}\` ${howItFailed(job)} (${job.html_url})`)}`);
  // A log holds whatever the pull request's code printed: none of it may be read as a workflow command.
  const token = randomUUID();
  deps.log(`::group::The last ${LOG_LINES} lines of ${job.name.replaceAll("\n", " ")}`);
  deps.log(`::stop-commands::${token}`);
  for (const line of lines.slice(-LOG_LINES)) deps.log(line);
  deps.log(`::${token}::`);
  deps.log("::endgroup::");
}

/** Whether a later run of this workflow exists for the same head: a push's second event, such as an edit of the body. */
async function replaced(env: Env, deps: Deps): Promise<boolean> {
  const own = (await read(env, deps, `actions/runs/${env.GITHUB_RUN_ID}`)) as { workflow_id: number; head_sha: string };
  const path = `actions/workflows/${own.workflow_id}/runs?head_sha=${own.head_sha}&per_page=100`;
  const { workflow_runs: runs } = (await read(env, deps, path)) as { workflow_runs: { id: number }[] };
  return runs.some(({ id }) => id > Number(env.GITHUB_RUN_ID));
}

async function cancelThisRun(env: Env, deps: Deps): Promise<void> {
  const response = await request(env, deps, `actions/runs/${env.GITHUB_RUN_ID}/force-cancel`, "POST");
  if (!response.ok) {
    deps.log(`::error::a newer run took over, and this one could not be cancelled (HTTP ${response.status})`);
    return;
  }
  deps.log("::notice::a newer run took over: cancelling this one, so that it holds no verdict");
  await deps.sleep(FORCE_CANCEL_WAIT_MS);
  deps.log("::error::this run was still alive after it was force-cancelled");
}

async function verdict(env: Env, deps: Deps): Promise<number> {
  const jobs = (await readJobs(env, deps)).filter((job) => !(job.status === "in_progress" && job.runner_name === env.RUNNER_NAME));
  const causes = jobs.filter(isCause);
  if (causes.length > 0) {
    for (const job of causes) await report(env, deps, job);
    return 1;
  }
  const cancelled = jobs.filter(({ conclusion }) => conclusion === "cancelled");
  if (cancelled.length === 0) return 0;
  if (await replaced(env, deps)) await cancelThisRun(env, deps);
  else deps.log(`::error::cancelled before they ended: ${escapeData(cancelled.map(({ name }) => name).join(", "))}`);
  return 1;
}

export async function run(env: Env, deps: Deps): Promise<number> {
  try {
    return await verdict(env, deps);
  } catch (cause) {
    deps.log(`::error::run-verdict could not read this run, so it does not pass: ${escapeData(cause instanceof Error ? cause.message : String(cause))}`);
    return 1;
  }
}

const entry = process.argv[1];
if (entry !== undefined && realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url))) {
  process.exitCode = await run(process.env, { fetch, log: console.log, sleep: (ms) => new Promise((done) => setTimeout(done, ms)) });
}
