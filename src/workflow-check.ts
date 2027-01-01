#!/usr/bin/env node
/**
 * THE WORKFLOW CHECK (HEY-680): every job has a time limit, a called workflow's jobs have one too, a newer push ends the older run, and a
 * workflow that ends a run at its first failure does so in a way that cannot read green.
 *
 *   limit         a job with no `timeout-minutes`, or one above 60 with no reason in a comment on the same line
 *   called-limit  a job that calls a reusable workflow whose jobs break `limit`, read at the ref it is called at
 *   newer-push    a workflow `pull_request` starts on `synchronize` that does not cancel the older run
 *   end-run       `actions/end-run` or `actions/run-verdict` missing, or set up so that it does not do its work
 *   write-token   a job that holds `actions: write` and has a checkout, an install or a `run` of the repository's code
 *
 * It also WARNS, and does not fail, when a job took much longer in the last week than in the week before (`slower-jobs.ts`). That reads the
 * job times with `gh`, so in CI the step sets `GH_TOKEN`; where they cannot be read, it says so and the check goes on.
 *
 * THE TREE IS A MAP, NOT A DISK, as in `layout-check`. A tree with no workflow is exit 2, never a pass.
 *
 * ONE LINE FOR A CONSUMER'S `ci.yml`: `npx --yes --package @hey-proxie/toolchain workflow-check` (exit 0 clean, 1 a problem, 2 unreadable).
 */

import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { calledLimitProblems, limitProblems, type ReadCalled } from "./workflow-check/limit-rules.ts";
import { endRunProblems } from "./workflow-check/end-run-rule.ts";
import { writeTokenProblems } from "./workflow-check/write-token-rule.ts";
import { newerPushProblems } from "./workflow-check/newer-push-rule.ts";
import { fetchCalled } from "./workflow-check/read-called.ts";
import { describeSlower, slowerJobs } from "./workflow-check/slower-jobs.ts";
import { isWorkflowPath, parseWorkflow, type Problem, type WorkflowTree } from "./workflow-check/workflows.ts";
import { ghApi, type GhApi } from "./workflow-check/job-times.ts";
import { writeLimits } from "./workflow-check/write-limits.ts";

export type { Problem, RuleName, WorkflowTree } from "./workflow-check/workflows.ts";
export type { ReadCalled } from "./workflow-check/limit-rules.ts";
export type WorkflowCheckResult = { ok: boolean; problems: Problem[]; message: string; workflowCount: number };

export const describeProblem = ({ rule, file, job, why }: Problem): string => `[${rule}] ${file}: ${job === undefined ? "" : `${job}: `}${why}`;

/** The check over a tree. A tree with no workflow is `ok: false` with no problem: nothing was read. Throws on what cannot be read. */
export async function checkWorkflowTree(tree: WorkflowTree, readCalled: ReadCalled = fetchCalled): Promise<WorkflowCheckResult> {
  const workflows = Object.keys(tree).filter(isWorkflowPath).sort().map((path) => parseWorkflow(path, tree[path]));
  if (workflows.length === 0) {
    return { ok: false, problems: [], message: "workflow-check: the tree holds no workflow, so nothing was checked", workflowCount: 0 };
  }
  const found = await Promise.all(workflows.map(async (workflow) => [
    ...limitProblems(workflow), ...await calledLimitProblems(workflow, tree, readCalled), ...newerPushProblems(workflow), ...endRunProblems(workflow),
    ...await writeTokenProblems(workflow, { tree, readCalled }),
  ]));
  const problems = found.flat();
  return { ok: problems.length === 0, problems, message: problems.map(describeProblem).join("\n"), workflowCount: workflows.length };
}

/** The workflows of the repository at `root`, by their path from it. */
export function readWorkflowTree(root: string): Record<string, string> {
  const directory = ".github/workflows";
  if (!existsSync(join(root, directory))) return {};
  const paths = readdirSync(join(root, directory)).map((name) => `${directory}/${name}`).filter(isWorkflowPath);
  return Object.fromEntries(paths.map((path) => [path, readFileSync(join(root, path), "utf8")]));
}

const EXIT = { ok: 0, problem: 1, unreadable: 2 } as const;
export type Output = { log: (line: string) => void; error: (line: string) => void };
export type Reads = { readCalled: ReadCalled; api: (root: string) => GhApi };
const REAL_READS: Reads = { readCalled: fetchCalled, api: (root) => ghApi(root, execFileSync) };

type Options = { root: string; write: boolean };

function optionsOf(argv: string[]): Options {
  const options = { root: process.cwd(), write: false };
  for (let at = 0; at < argv.length; at += 1) {
    if (argv[at] === "--write") options.write = true;
    else if (argv[at] === "--root" && argv[at + 1] !== undefined) options.root = argv[++at];
    else throw new Error(`unknown or incomplete argument ${argv[at]}: usage is workflow-check [--root <dir>] [--write]`);
  }
  return options;
}

function addLimits(root: string, output: Output, api: GhApi): void {
  for (const { path, text, added } of writeLimits(readWorkflowTree(root), api)) {
    writeFileSync(join(root, path), text);
    for (const line of added) output.log(`workflow-check: wrote ${path}: ${line}`);
  }
}

/** Never changes the exit code: a job that cannot be timed is said to be so, and is not a problem of the tree. */
function warnOfSlowerJobs(tree: WorkflowTree, output: Output, api: GhApi): void {
  const annotation = process.env.GITHUB_ACTIONS === "true" ? "::warning::" : "";
  try {
    for (const slower of slowerJobs(tree, api, Date.now())) output.log(`${annotation}${describeSlower(slower)}`);
  } catch (cause) {
    const why = (cause instanceof Error ? cause.message : String(cause)).split("\n")[0];
    output.log(`workflow-check: job times were not read, so a job that became slower is not warned about: ${why}`);
  }
}

async function run(argv: string[], output: Output, reads: Reads): Promise<number> {
  const { root, write } = optionsOf(argv);
  if (write) addLimits(root, output, reads.api(root));
  const tree = readWorkflowTree(root);
  const result = await checkWorkflowTree(tree, reads.readCalled);
  if (result.workflowCount === 0) {
    output.error(result.message);
    return EXIT.unreadable;
  }
  warnOfSlowerJobs(tree, output, reads.api(root));
  if (result.ok) {
    output.log(`workflow-check: ok (${result.workflowCount} workflows read under ${root})`);
    return EXIT.ok;
  }
  for (const problem of result.problems) output.error(describeProblem(problem));
  return EXIT.problem;
}

/** The command. Returns the exit code instead of exiting, so a test can run it. */
export async function main(argv: string[], output: Output = console, reads: Reads = REAL_READS): Promise<number> {
  try {
    return await run(argv, output, reads);
  } catch (cause) {
    output.error(`workflow-check: cannot read: ${cause instanceof Error ? cause.message : String(cause)}`);
    return EXIT.unreadable;
  }
}

// Run as the `workflow-check` bin (a symlink in node_modules/.bin, so both sides are resolved); importing the module runs nothing.
const entry = process.argv[1];
if (entry !== undefined && existsSync(entry) && realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url))) {
  process.exitCode = await main(process.argv.slice(2));
}
