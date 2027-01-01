/**
 * END A RUN AT ITS FIRST FAILURE (HEY-680). The one step of a small job, `end-<job>`, that waits for `<job>` and runs only when it failed or was cut
 * short. It writes why as an annotation, cancels the run and exits 1: its failed step is the mark that tells a run that was ended from one that was
 * cancelled. A job of its own, so that only a job that runs none of the repository's code holds `actions: write`.
 *
 * The runner runs this file with `node` and installs nothing.
 */
import { readFileSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { escapeData, failedSteps, isEndRunStep, messageOf, readJobs, realDeps, request, type Deps, type Env, type Job } from "../shared/run-api.ts";

/** The words `scripts/early-end-minutes.ts` and `run-verdict` find a run that was ended early by. */
export const MARK = "ENDED EARLY";
/** Never `merge_group`: no run is ended early in the merge queue. */
const ENDS = ["pull_request"];
const JOB_READS = 3;
const JOB_WAIT_MS = 3000;

const input = (env: Env, name: string): string => (env[`INPUT_${name.toUpperCase()}`] ?? "").trim();

/** Whether GitHub gives this run a read-only token: a fork's pull request, or Dependabot's. */
function readOnly(env: Env): boolean {
  const { pull_request: pull } = JSON.parse(readFileSync(String(env.GITHUB_EVENT_PATH), "utf8")) as { pull_request?: { head?: { repo?: { fork?: boolean } } } };
  return env.GITHUB_ACTOR === "dependabot[bot]" || pull?.head?.repo?.fork === true;
}

/** Whether `job` is `name`, a matrix leg of it, or a job of the workflow it calls. */
const isNamed = (job: Job, name: string): boolean => job.name === name || job.name.startsWith(`${name} (`) || job.name.startsWith(`${name} / `);

/** The mark: this action's own step, failed. */
const endedTheRun = (job: Job): boolean => (job.steps ?? []).some((step) => isEndRunStep(step) && step.conclusion === "failure");

/** A failure of the job this one waits for, or of one before it that the run was left to go on past. */
type Cause = { cause: string; isOwn: boolean };

/** Why the job that is waited for did not end well, or undefined when it did. */
function breakOf(named: Job[]): string | undefined {
  const failed = named.find(({ conclusion }) => conclusion === "failure");
  if (failed !== undefined) {
    const step = failedSteps(failed)[0]?.name;
    return `job \`${failed.name}\` failed${step === undefined ? "" : ` at step \`${step}\``} (${failed.html_url})`;
  }
  // The run is not cancelled, or this job would not run: a job of it that reads `cancelled` was cut by itself.
  const cut = named.find(({ conclusion }) => conclusion === "cancelled");
  return cut === undefined ? undefined : `job \`${cut.name}\` was cancelled before it ended, as at its time limit (${cut.html_url})`;
}

const namesIn = (list: string): string[] => list.split(/[,\n]/).map((name) => name.trim()).filter(Boolean);

/** Why this run should end now, or undefined when nothing has failed. */
function causeOf(env: Env, jobs: Job[]): Cause | undefined {
  const waitedFor = input(env, "failed-job");
  const named = jobs.filter((job) => isNamed(job, waitedFor));
  if (named.length === 0) {
    // The jobs could not be read. A must-finish job's end job runs after a success too; every other runs only after a failure.
    if (namesIn(input(env, "must-finish")).includes(waitedFor)) return undefined;
    return { cause: `job \`${waitedFor}\` failed (see the run)`, isOwn: true };
  }
  const own = breakOf(named);
  if (own !== undefined) return { cause: own, isOwn: true };
  const earlier = jobs.find(endedTheRun);
  return earlier && { cause: `job \`${earlier.name}\` ended the run earlier (${earlier.html_url})`, isOwn: false };
}

/** The named jobs that have not finished, one that is not listed yet included. */
function unfinished(env: Env, jobs: Job[]): string[] {
  return namesIn(input(env, "must-finish")).filter((name) => {
    const named = jobs.filter((job) => isNamed(job, name));
    return named.length === 0 || named.some((job) => job.status !== "completed");
  });
}

/** The run's jobs, read again while the one waited for is not yet recorded as completed. */
async function jobsOf(env: Env, deps: Deps, attempt = 1): Promise<Job[]> {
  try {
    const { jobs } = await readJobs(env, deps);
    const pending = jobs.some((job) => isNamed(job, input(env, "failed-job")) && job.status !== "completed");
    if (!pending || attempt === JOB_READS) return jobs;
    await deps.sleep(JOB_WAIT_MS);
    return jobsOf(env, deps, attempt + 1);
  } catch (cause) {
    deps.log(`::warning::end-run: ${escapeData(messageOf(cause))}`);
    return [];
  }
}

/** Cancels the run. False when GitHub refuses, so nothing was ended. */
async function cancel(env: Env, deps: Deps): Promise<boolean> {
  const response = await request(env, deps, `actions/runs/${env.GITHUB_RUN_ID}/cancel`, "POST");
  // 409: the run is already being cancelled, by another job that failed.
  if (response.ok || response.status === 409) return true;
  deps.log(`::notice::end-run: the cancel was refused (HTTP ${response.status}), so nothing was ended`);
  return false;
}

export async function run(env: Env, deps: Deps): Promise<number> {
  const quiet = (why: string): number => {
    deps.log(`::notice::end-run: ${escapeData(why)}`);
    return 0;
  };
  if (!ENDS.includes(String(env.GITHUB_EVENT_NAME))) return quiet(`a ${env.GITHUB_EVENT_NAME} run goes to the end`);
  if (readOnly(env)) return quiet("this run's token is read-only, so nothing is ended");
  if (input(env, "failed-job") === "") {
    deps.log("::error::end-run: the input failed-job names no job, so nothing is ended");
    return 1;
  }
  const jobs = await jobsOf(env, deps);
  const why = causeOf(env, jobs);
  if (why === undefined) return quiet("no job has failed");
  // Before the cancel, which may stop this step before it writes anything.
  deps.log(`::error title=${MARK}::${MARK}: ${escapeData(why.cause)}`);
  // A job that ends the run for an earlier failure, after its own job finished well, must not read as failed.
  const marked = why.isOwn ? 1 : 0;
  const waiting = unfinished(env, jobs);
  if (waiting.length > 0) {
    deps.log(`::notice::end-run: leaving the run to finish ${escapeData(waiting.join(", "))}`);
    return marked;
  }
  return (await cancel(env, deps)) ? marked : 0;
}

const entry = process.argv[1];
if (entry !== undefined && realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url))) {
  process.exitCode = await run(process.env, realDeps);
}
