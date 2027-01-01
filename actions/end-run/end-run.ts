/**
 * END A RUN AT ITS FIRST FAILURE (HEY-680). The last step of a job, with `if: failure() || cancelled()`. The job that failed, or hit its limit,
 * writes why as an annotation and cancels the run. It then exits 1: the failed step is the mark that tells this job from one the cancel only
 * stopped, since GitHub reads both as `cancelled`.
 *
 * The runner runs this file with `node` and installs nothing.
 */
import { readFileSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { escapeData, isEndRunStep, messageOf, readJobs, realDeps, request, type Deps, type Env, type Job } from "../shared/run-api.ts";

/** The words `scripts/early-end-minutes.ts` and `run-verdict` find a run that was ended early by. */
export const MARK = "ENDED EARLY";
const ENDS = ["pull_request", "merge_group"];
/** GitHub's start time is to the second, and the limit's clock may start a moment after it. */
const LIMIT_TOLERANCE_SECONDS = 10;
const STEP_READS = 3;
const STEP_WAIT_MS = 3000;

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

type Found = { jobs: Job[]; own: Job | undefined; now: number };

function ownFailure(env: Env, { own, now }: Found): string | undefined {
  const name = own?.name ?? String(env.GITHUB_JOB);
  const at = own?.html_url ?? `${env.GITHUB_SERVER_URL}/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}`;
  if (input(env, "job-status") === "failure") {
    const step = own?.steps?.find(({ conclusion }) => conclusion === "failure")?.name;
    return `job \`${name}\` failed${step === undefined ? "" : ` at step \`${step}\``} (${at})`;
  }
  const limit = Number(input(env, "limit-minutes"));
  const ran = own?.started_at ? (now - Date.parse(own.started_at)) / 1000 : 0;
  return limit > 0 && ran >= limit * 60 - LIMIT_TOLERANCE_SECONDS ? `job \`${name}\` hit its limit of ${limit} minutes (${at})` : undefined;
}

/** Why this run should end now, or a line saying why it should not. */
function causeOf(env: Env, found: Found): { cause: string } | { quiet: string } {
  const failedJob = input(env, "failed-job");
  if (failedJob !== "") {
    const job = found.jobs.find((each) => isNamed(each, failedJob) && each.conclusion === "failure");
    return { cause: `job \`${job?.name ?? failedJob}\` failed (${job?.html_url ?? "see the run"})` };
  }
  if (input(env, "job-status") === "success") {
    const earlier = found.jobs.find((job) => job.id !== found.own?.id && endedTheRun(job));
    return earlier ? { cause: `job \`${earlier.name}\` failed earlier (${earlier.html_url})` } : { quiet: "no job has failed" };
  }
  const cause = ownFailure(env, found);
  return cause === undefined ? { quiet: "this job was cancelled before its limit, by a newer run or by a person" } : { cause };
}

/** The named jobs that have not finished, one that is not listed yet included. */
function unfinished(env: Env, { jobs, own }: Found): string[] {
  const names = input(env, "must-finish").split(/[,\n]/).map((name) => name.trim()).filter(Boolean);
  return names.filter((name) => {
    if (own && isNamed(own, name)) return jobs.some((job) => job.id !== own.id && isNamed(job, name) && job.status !== "completed");
    const named = jobs.filter((job) => isNamed(job, name));
    return named.length === 0 || named.some((job) => job.status !== "completed");
  });
}

/** GitHub records a step's result a few seconds after it ends: a job that failed and shows no failed step yet is read again. */
const lacksItsFailedStep = (env: Env, own: Job | undefined): boolean =>
  input(env, "job-status") === "failure" && own !== undefined && !own.steps?.some(({ conclusion }) => conclusion === "failure");

async function find(env: Env, deps: Deps, attempt = 1): Promise<Found> {
  try {
    const { jobs, now } = await readJobs(env, deps);
    const own = jobs.find((job) => job.runner_name === env.RUNNER_NAME && job.status === "in_progress");
    if (attempt === STEP_READS || !lacksItsFailedStep(env, own)) return { jobs, now, own };
    await deps.sleep(STEP_WAIT_MS);
    return find(env, deps, attempt + 1);
  } catch (cause) {
    deps.log(`::warning::end-run: ${escapeData(messageOf(cause))}`);
    return { jobs: [], now: Date.now(), own: undefined };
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
  const found = await find(env, deps);
  const why = causeOf(env, found);
  if ("quiet" in why) return quiet(why.quiet);
  // Before the cancel, which may stop this step before it writes anything.
  deps.log(`::error title=${MARK}::${MARK}: ${escapeData(why.cause)}`);
  // A must-finish job that succeeded ends the run for another, and must not read as failed itself. The job that stands in for a called
  // workflow's job fails whatever its status: it carries the mark that job cannot.
  const marked = input(env, "failed-job") === "" && input(env, "job-status") === "success" ? 0 : 1;
  const waiting = unfinished(env, found);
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
