/**
 * How long jobs really took, read with `gh`: what `--write` sizes a limit from, and what the warning of a slower job compares.
 */
import type { execFileSync } from "node:child_process";

/** A `GET` of the repository's API: the path after `repos/{owner}/{repo}/`, and its parsed answer. */
export type GhApi = (path: string) => unknown;
/** `gh` fills in `{owner}` and `{repo}` from the remote of the directory it runs in. */
export function ghApi(root: string, run: typeof execFileSync): GhApi {
  return (path) => {
    const text = String(run("gh", ["api", `repos/{owner}/{repo}/${path}`], { cwd: root, encoding: "utf8", maxBuffer: 1 << 27, stdio: ["ignore", "pipe", "pipe"] }));
    return JSON.parse(text) as unknown;
  };
}

export type RanJob = { name: string; conclusion: string | null; started_at: string; completed_at: string };

export const secondsOf = (job: RanJob): number => (Date.parse(job.completed_at) - Date.parse(job.started_at)) / 1000;

/** The successful jobs of the runs of one workflow that `query` picks; none for a workflow GitHub does not know yet. */
export function successfulJobs(file: string, query: string, api: GhApi): RanJob[] {
  let runs: { id: number }[];
  try {
    ({ workflow_runs: runs } = api(`actions/workflows/${file}/runs?${query}`) as { workflow_runs: { id: number }[] });
  } catch (cause) {
    if (/HTTP 404/.test(String((cause as { stderr?: unknown }).stderr ?? cause))) return [];
    throw cause;
  }
  const jobs = runs.flatMap(({ id }) => (api(`actions/runs/${id}/jobs?per_page=100`) as { jobs: RanJob[] }).jobs);
  return jobs.filter(({ conclusion }) => conclusion === "success");
}
