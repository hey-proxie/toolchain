/**
 * `workflow-check --write`: a limit for each job that has none, from that job's real times. It adds lines under `runs-on` as text, so that
 * comments and layout survive, and it never changes a limit that is there.
 */
import { basename } from "node:path";
import { isMap, isNode, isScalar } from "yaml";
import { secondsOf, successfulJobs, type GhApi, type RanJob } from "./job-times.ts";
import { isWorkflowPath, jobName, parseWorkflow, type Job, type Workflow, type WorkflowTree } from "./workflows.ts";

export type Written = { path: string; text: string; added: string[] };

const RUNS_READ = 30;
const TIMES_THE_LONGEST = 3;
const ROUNDED_TO = 5;
const LEAST_MINUTES = 5;
const MOST_MINUTES = 60;
const UNMEASURED_MINUTES = 30;

/** Whether the run's job name is one of this job: itself, a matrix leg of it, or a name its expressions fill in. */
function isRunOf(name: string, ran: string): boolean {
  const parts = name.split(/\$\{\{.*?\}\}/);
  // A name that is all expression would match every job of the workflow.
  if (!parts.some((part) => /\w/.test(part))) return false;
  const literal = parts.map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return new RegExp(`^${literal.join(".*")}( \\(.*\\))?$`).test(ran);
}

export function limitFor(seconds: number | undefined): number {
  if (seconds === undefined) return UNMEASURED_MINUTES;
  const rounded = Math.ceil((TIMES_THE_LONGEST * seconds) / 60 / ROUNDED_TO) * ROUNDED_TO;
  return Math.min(Math.max(rounded, LEAST_MINUTES), MOST_MINUTES);
}

function longestSeconds(name: string, ran: RanJob[]): number | undefined {
  const times = ran.filter((job) => isRunOf(name, job.name)).map(secondsOf);
  return times.length === 0 ? undefined : Math.max(...times);
}

/** Where the line after `runs-on` begins, and the indentation of `runs-on`. */
function placeUnderRunsOn({ document, text, file }: Workflow, job: string): { at: number; indent: string } {
  const node = document.getIn(["jobs", job], true);
  if (isMap(node) && node.flow) throw new Error(`${file}: ${job} is written in braces, so add its limit by hand`);
  const pair = isMap(node) ? node.items.find(({ key }) => isScalar(key) && key.value === "runs-on") : undefined;
  if (!pair || !isScalar(pair.key) || !pair.key.range || !isNode(pair.value) || !pair.value.range) {
    throw new Error(`${file}: ${job} has no runs-on to write its limit under`);
  }
  const keyStart = pair.key.range[0];
  const indent = text.slice(text.lastIndexOf("\n", keyStart) + 1, keyStart);
  if (indent.trim() !== "") throw new Error(`${file}: ${job} is written on one line, so add its limit by hand`);
  const valueEnd = text.slice(0, pair.value.range[1]).trimEnd().length;
  const lineEnd = text.indexOf("\n", valueEnd);
  return { at: lineEnd === -1 ? text.length : lineEnd, indent };
}

const lacksLimit = (job: Job): boolean => job.uses === undefined && job["timeout-minutes"] === undefined;

function writtenWorkflow(workflow: Workflow, api: GhApi): Written[] {
  const missing = Object.entries(workflow.jobs).filter(([, job]) => lacksLimit(job));
  if (missing.length === 0) return [];
  const ran = successfulJobs(basename(workflow.file), `status=completed&per_page=${RUNS_READ}`, api);
  const insertions = missing.map(([id, job]) => {
    const seconds = longestSeconds(jobName(id, job), ran);
    const note = seconds === undefined ? " # no run measured yet" : "";
    const { at, indent } = placeUnderRunsOn(workflow, id);
    const line = `timeout-minutes: ${limitFor(seconds)}${note}`;
    return { at, text: `\n${indent}${line}`, added: `${id}: ${line}` };
  });
  // From the end of the file backwards, so that an insertion moves no position still to be written at.
  const text = [...insertions].sort((a, b) => b.at - a.at).reduce((done, insertion) => done.slice(0, insertion.at) + insertion.text + done.slice(insertion.at), workflow.text);
  return [{ path: workflow.file, text, added: insertions.map(({ added }) => added) }];
}

export function writeLimits(tree: WorkflowTree, api: GhApi): Written[] {
  return Object.keys(tree).filter(isWorkflowPath).sort().flatMap((path) => writtenWorkflow(parseWorkflow(path, tree[path]), api));
}
