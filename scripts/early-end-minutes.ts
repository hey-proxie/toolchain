/**
 * THE MINUTES SAVED BY ENDING RUNS EARLY (HEY-680): `tsx scripts/early-end-minutes.ts <owner/repo>...`, reading with `gh`.
 *
 * For each run that holds the `ENDED EARLY` mark, it adds up over the cancelled jobs the median time of that job in the last 20 green runs
 * less the time it ran. A job that never started counts in full. It prints one row per run, oldest first, the total of the first 10 and the
 * total of all.
 */
import { execFileSync } from "node:child_process";
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { MARK } from "../actions/end-run/end-run.ts";

/** A `GET` of the API by its path, and the parsed answer. */
export type Api = (path: string) => unknown;

const GREEN_RUNS = 20;
const ENDED_CONCLUSIONS = ["cancelled", "failure"];
const EVENTS = ["pull_request", "merge_group"];
const RED_RUNS_COUNTED = 10;

type Run = { id: number; workflow_id: number; event: string; created_at: string; html_url: string };
type Job = { id: number; name: string; conclusion: string | null; started_at: string | null; completed_at: string | null; runner_id: number | null; steps?: { name?: string; conclusion: string | null }[] };
export type Row = { url: string; created: string; minutes: number };

const minutesOf = (job: Job): number => (job.runner_id && job.started_at && job.completed_at
  ? Math.max(0, Date.parse(job.completed_at) - Date.parse(job.started_at)) / 60_000 : 0);

const median = (values: number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  const half = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2;
};

const jobsOf = (api: Api, repository: string, run: number): Job[] =>
  (api(`repos/${repository}/actions/runs/${run}/jobs?per_page=100`) as { jobs: Job[] }).jobs;

const runsOf = (api: Api, path: string): Run[] => (api(path) as { workflow_runs: Run[] }).workflow_runs;

/** The median minutes of each job, by name, in a workflow's last green runs. */
function greenMinutes(api: Api, repository: string, workflow: number): Map<string, number> {
  const runs = runsOf(api, `repos/${repository}/actions/workflows/${workflow}/runs?status=success&per_page=${GREEN_RUNS}`);
  const times = new Map<string, number[]>();
  for (const job of runs.flatMap(({ id }) => jobsOf(api, repository, id))) {
    if (job.conclusion === "success") times.set(job.name, [...(times.get(job.name) ?? []), minutesOf(job)]);
  }
  return new Map([...times].map(([name, minutes]) => [name, median(minutes)]));
}

/** A job that may have written the mark: it has a failed step, or its end-run step was cut by the cancel it asked for. */
const mayHaveEnded = ({ steps = [] }: Job): boolean =>
  steps.some(({ name = "", conclusion }) => conclusion === "failure" || (conclusion === "cancelled" && name.includes("/actions/end-run@")));

/** Whether a job of the run wrote the mark. Only a run with a cancelled job was ended. */
function wasEnded(api: Api, repository: string, jobs: Job[]): boolean {
  if (!jobs.some(({ conclusion }) => conclusion === "cancelled")) return false;
  return jobs.filter(mayHaveEnded).some(({ id }) => (api(`repos/${repository}/check-runs/${id}/annotations`) as { title: string | null }[]).some(({ title }) => title === MARK));
}

export function rowsOf(api: Api, repository: string): Row[] {
  const runs = ENDED_CONCLUSIONS.flatMap((conclusion) => runsOf(api, `repos/${repository}/actions/runs?status=${conclusion}&per_page=100`));
  const medians = new Map<number, Map<string, number>>();
  return runs.filter(({ event }) => EVENTS.includes(event)).flatMap((run) => {
    const jobs = jobsOf(api, repository, run.id);
    if (!wasEnded(api, repository, jobs)) return [];
    const usual = medians.get(run.workflow_id) ?? greenMinutes(api, repository, run.workflow_id);
    medians.set(run.workflow_id, usual);
    const saved = jobs.filter(({ conclusion }) => conclusion === "cancelled")
      .reduce((total, job) => total + Math.max(0, (usual.get(job.name) ?? 0) - minutesOf(job)), 0);
    return [{ url: run.html_url, created: run.created_at, minutes: saved }];
  });
}

export function report(rows: Row[]): string {
  const oldestFirst = [...rows].sort((a, b) => a.created.localeCompare(b.created));
  const total = (some: Row[]): string => some.reduce((sum, { minutes }) => sum + minutes, 0).toFixed(1);
  const first = oldestFirst.slice(0, RED_RUNS_COUNTED);
  return [
    ...oldestFirst.map(({ created, minutes, url }) => `${created}  ${minutes.toFixed(1).padStart(8)} min  ${url}`),
    `first ${first.length} ended runs: ${total(first)} minutes saved`,
    `all ${rows.length} ended runs: ${total(rows)} minutes saved`,
  ].join("\n");
}

const gh: Api = (path) => JSON.parse(execFileSync("gh", ["api", path], { encoding: "utf8", maxBuffer: 1 << 27 })) as unknown;

const entry = process.argv[1];
if (entry !== undefined && realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url))) {
  const repositories = process.argv.slice(2);
  if (repositories.length === 0) {
    console.error("usage: early-end-minutes <owner/repo>...");
    process.exitCode = 2;
  } else console.log(report(repositories.flatMap((repository) => rowsOf(gh, repository))));
}
