/**
 * A JOB THAT BECAME MUCH SLOWER IS WARNED ABOUT (HEY-680). A time limit does not tell slow from stuck: a job that grows a little every day passes
 * for weeks while it takes most of the minutes. So the median of each job's successful runs of the last week is set beside that of the week
 * before. It is a warning and never a failure: slower may be right.
 *
 * Only workflows a pull request or the merge queue starts are read, and a few runs of each, so that the check stays within the token's rate limit.
 */
import { basename } from "node:path";
import { isWorkflowPath, parseWorkflow, type WorkflowTree } from "./workflows.ts";
import { secondsOf, successfulJobs, type GhApi, type RanJob } from "./write-limits.ts";

const DAY_MS = 86_400_000;
const WINDOW_DAYS = 7;
const RUNS_PER_WINDOW = 5;
/** Fewer successful runs than this in either week is too little to compare. */
const LEAST_RUNS = 3;
const TIMES_SLOWER = 1.5;
/** A job of seconds may double without costing anything. */
const LEAST_SECONDS_SLOWER = 120;

export type Slower = { file: string; job: string; before: number; now: number };

const median = (values: number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  const half = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2;
};

function secondsByName(jobs: RanJob[]): Map<string, number[]> {
  const times = new Map<string, number[]>();
  for (const job of jobs) times.set(job.name, [...(times.get(job.name) ?? []), secondsOf(job)]);
  return times;
}

const day = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

/** The two weeks before `now`, as the API's `created` filter takes them. The ranges share no day. */
function weeks(now: number): { before: string; recent: string } {
  const start = (weeksBack: number): number => now - weeksBack * WINDOW_DAYS * DAY_MS;
  return { before: `${day(start(2))}..${day(start(1))}`, recent: `${day(start(1) + DAY_MS)}..${day(now)}` };
}

function slowerInWorkflow(file: string, api: GhApi, now: number): Slower[] {
  const read = (created: string): Map<string, number[]> =>
    secondsByName(successfulJobs(basename(file), `status=success&per_page=${RUNS_PER_WINDOW}&created=${created}`, api));
  const { before, recent } = weeks(now);
  const earlier = read(before);
  if (earlier.size === 0) return [];
  return [...read(recent)].flatMap(([job, times]) => {
    const past = earlier.get(job) ?? [];
    if (times.length < LEAST_RUNS || past.length < LEAST_RUNS) return [];
    const [was, is] = [median(past), median(times)];
    return is >= was * TIMES_SLOWER && is - was >= LEAST_SECONDS_SLOWER ? [{ file, job, before: was, now: is }] : [];
  });
}

export function slowerJobs(tree: WorkflowTree, api: GhApi, now: number): Slower[] {
  return Object.keys(tree).filter(isWorkflowPath).sort().flatMap((file) => {
    const { on } = parseWorkflow(file, tree[file]);
    return "pull_request" in on || "merge_group" in on ? slowerInWorkflow(file, api, now) : [];
  });
}

const minutes = (seconds: number): string => `${(seconds / 60).toFixed(1)} minutes`;

export const describeSlower = ({ file, job, before, now }: Slower): string =>
  `[slower] ${file}: ${job}: took ${minutes(now)} in the last week and ${minutes(before)} the week before (medians of successful runs)`;
