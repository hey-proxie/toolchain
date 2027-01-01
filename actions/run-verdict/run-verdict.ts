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
 * The runner runs this file with `node` and installs nothing.
 */
import { randomUUID } from "node:crypto";
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  carriesEndRun, escapeData, failedSteps, isEndRunStep, messageOf, read, readJobs, realDeps, request, type Deps, type Env, type Job,
} from "../shared/run-api.ts";

const LOG_LINES = 150;
const SAID = "##[error]ENDED EARLY: ";
const FORCE_CANCEL_WAIT_MS = 60_000;

/** A job the run was ended for, and not one the cancel stopped or one that is allowed to fail. */
const isCause = (job: Job): boolean =>
  carriesEndRun(job) && (job.conclusion === "failure" || (job.conclusion === "cancelled" && failedSteps(job).length > 0));

async function logOf(env: Env, deps: Deps, job: Job): Promise<string[]> {
  const response = await request(env, deps, `actions/jobs/${job.id}/logs`);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return (await response.text()).trimEnd().split("\n");
}

/** The failed step of the job itself, and not the end-run step that reports it. */
const ownFailedStep = (job: Job): string | undefined => failedSteps(job).find((step) => !isEndRunStep(step))?.name;

/** What `end-run` said, with the step it could not yet see; or, where it said nothing, what the job's steps show. */
function headline(job: Job, said: string | undefined): string {
  const step = ownFailedStep(job);
  const at = step === undefined ? "" : ` at step \`${step}\``;
  if (said !== undefined) return step === undefined || / at step | hit its limit /.test(said) ? said : `${said}, failed${at}`;
  const how = step === undefined ? "was cut before a step failed, as at its time limit" : `failed${at}`;
  return `job \`${job.name}\` ${how} (${job.html_url})`;
}

/** What `end-run` wrote in a job's log as the reason it ended the run. */
const saidIn = (lines: string[]): string | undefined => lines.filter((line) => line.includes(SAID)).at(-1)?.split(SAID)[1];

/**
 * The cancel can reach the runner before the end-run step's own exit does, and GitHub then records that step as `cancelled`: such a job is the
 * cause when its log holds what `end-run` said.
 */
async function wasInterrupted(env: Env, deps: Deps, job: Job): Promise<boolean> {
  if (!(job.steps ?? []).some((step) => isEndRunStep(step) && step.conclusion === "cancelled")) return false;
  try {
    return saidIn(await logOf(env, deps, job)) !== undefined;
  } catch {
    return false; // The job stays among the cancelled ones, and those never pass.
  }
}

async function causesAmong(env: Env, deps: Deps, jobs: Job[]): Promise<Job[]> {
  const found = await Promise.all(jobs.map(async (job) => isCause(job) || wasInterrupted(env, deps, job)));
  return jobs.filter((_job, at) => found[at]);
}

async function report(env: Env, deps: Deps, job: Job): Promise<void> {
  let lines: string[];
  try {
    lines = await logOf(env, deps, job);
  } catch (cause) {
    lines = [`(its log could not be read: ${messageOf(cause)}; see ${job.html_url})`];
  }
  deps.log(`::error title=The job that failed::${escapeData(headline(job, saidIn(lines)))}`);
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
  const jobs = (await readJobs(env, deps)).jobs.filter((job) => !(job.status === "in_progress" && job.runner_name === env.RUNNER_NAME));
  const causes = await causesAmong(env, deps, jobs);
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
    deps.log(`::error::run-verdict could not read this run, so it does not pass: ${escapeData(messageOf(cause))}`);
    return 1;
  }
}

const entry = process.argv[1];
if (entry !== undefined && realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url))) {
  process.exitCode = await run(process.env, realDeps);
}
