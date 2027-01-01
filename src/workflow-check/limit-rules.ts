/**
 * THE `limit` AND `called-limit` RULES. A job with no `timeout-minutes` may run for GitHub's default of 6 hours, and a caller cannot limit the
 * jobs of a reusable workflow from outside: GitHub refuses the key beside `uses:`. So a called workflow is read, and its jobs are judged too.
 */
import { parseWorkflow, restOfLine, type Job, type Problem, type Workflow, type WorkflowTree } from "./workflows.ts";

/** A longer limit needs its reason written beside it. */
export const MAX_UNEXPLAINED_MINUTES = 60;
/** GitHub's own depth limit for workflows that call workflows. */
const MAX_CALL_DEPTH = 10;

/** Reads a reusable workflow that is not in the tree, named as `uses:` names it: `owner/repo/path@ref`. */
export type ReadCalled = (uses: string) => Promise<string>;

/** What is wrong with the limit of a job that runs steps, or undefined. */
function limitFault(workflow: Workflow, id: string, minutes: unknown): string | undefined {
  if (minutes === undefined) return "no timeout-minutes, so GitHub lets it run for 6 hours";
  if (typeof minutes !== "number" || !Number.isInteger(minutes) || minutes < 1) {
    return `timeout-minutes is ${JSON.stringify(minutes)}, not a whole number from 1 up`;
  }
  if (minutes <= MAX_UNEXPLAINED_MINUTES || /#\s*\S/.test(restOfLine(workflow, ["jobs", id, "timeout-minutes"]))) return undefined;
  return `timeout-minutes is ${minutes}, above ${MAX_UNEXPLAINED_MINUTES}, with no reason in a comment on the same line`;
}

export function limitProblems(workflow: Workflow): Problem[] {
  return Object.entries(workflow.jobs).flatMap(([job, definition]) => {
    if (definition.uses !== undefined) return [];
    const why = limitFault(workflow, job, definition["timeout-minutes"]);
    return why === undefined ? [] : [{ rule: "limit" as const, file: workflow.file, job, why }];
  });
}

/** `from` is the called workflow that makes the call, when it is one of another repository: its `./` paths are that repository's. */
export type Call = { tree: WorkflowTree; readCalled: ReadCalled; depth: number; from?: string };

/** `uses` as this tree names it: a `./` path inside another repository's workflow is a file of that repository, at the same ref. */
export function resolved(uses: string, from: string | undefined): string {
  const remote = /^([^/.][^/]*\/[^/]+)\/[^@]+@(.+)$/.exec(from ?? "");
  return remote !== null && uses.startsWith("./") ? `${remote[1]}/${uses.slice(2)}@${remote[2]}` : uses;
}

/** The workflow `uses` names: a `./` path from the tree, any other at its own ref. */
export async function calledWorkflow(uses: string, { tree, readCalled }: Call): Promise<Workflow> {
  if (!uses.startsWith("./")) return parseWorkflow(uses, await readCalled(uses));
  const path = uses.slice(2);
  if (tree[path] === undefined) throw new Error(`${uses} is called and is not in the tree`);
  return parseWorkflow(path, tree[path]);
}

/** Every job of the called workflow, and of the workflows it calls, that has no acceptable limit. */
async function faultsInCalled(uses: string, call: Call): Promise<string[]> {
  if (call.depth > MAX_CALL_DEPTH) throw new Error(`${uses} is called more than ${MAX_CALL_DEPTH} workflows deep`);
  const target = resolved(uses, call.from);
  const called = await calledWorkflow(target, call);
  const own = limitProblems(called).map(({ job, why }) => `in its job ${job}: ${why}`);
  const nested = await Promise.all(Object.values(called.jobs).flatMap((job: Job) => (job.uses === undefined ? [] : [
    faultsInCalled(job.uses, { ...call, depth: call.depth + 1, from: target }),
  ])));
  return [...own, ...nested.flat()];
}

export async function calledLimitProblems(workflow: Workflow, tree: WorkflowTree, readCalled: ReadCalled): Promise<Problem[]> {
  const found = await Promise.all(Object.entries(workflow.jobs).map(async ([job, { uses }]) => {
    if (uses === undefined) return [];
    const faults = await faultsInCalled(uses, { tree, readCalled, depth: 1 });
    return faults.map((fault) => ({ rule: "called-limit" as const, file: workflow.file, job, why: `calls ${uses}: ${fault}` }));
  }));
  return found.flat();
}
