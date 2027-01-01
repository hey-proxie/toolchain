/**
 * THE `newer-push` RULE. A push to a pull request must end the run of the push before it, or both run to the end.
 */
import { commentAbove, expressionOf, type Problem, type Workflow } from "./workflows.ts";

const OPT_OUT = /#\s*workflow-check:\s*keeps older runs:\s*\S/;
const NAMES_THE_PULL_REQUEST = /pull_request\.number|head_ref|github\.ref\b/;

/** Whether `pull_request` starts the workflow when commits are pushed: `synchronize` is among GitHub's default types. */
function startsOnPush({ on }: Workflow): boolean {
  if (!("pull_request" in on)) return false;
  const types = (on.pull_request as { types?: string | string[] } | null)?.types;
  return types === undefined || [types].flat().includes("synchronize");
}

/** Whether a `cancel-in-progress` is true when the event is `pull_request`. */
function cancelsPullRequestRuns(value: unknown): boolean {
  if (value === true) return true;
  const expression = expressionOf(value);
  if (expression.includes("&&")) return false;
  return expression.split("||").map((term) => term.trim()).some((term) => {
    // A pull request's ref is `refs/pull/N/merge`, so it differs from every branch.
    if (term === "true" || term === "github.event_name == 'pull_request'" || /^github\.ref != 'refs\/heads\/[^']+'$/.test(term)) return true;
    const other = /^github\.event_name != '([a-z_]+)'$/.exec(term)?.[1];
    return other !== undefined && other !== "pull_request";
  });
}

function concurrencyFault(concurrency: unknown): string | undefined {
  if (concurrency === undefined) return "has no concurrency group, so a newer push leaves the older run going";
  const { group, "cancel-in-progress": cancel } = (typeof concurrency === "string" ? { group: concurrency } : concurrency) as Record<string, unknown>;
  if (!NAMES_THE_PULL_REQUEST.test(String(group))) return "its concurrency group does not name the pull request (pull_request.number, head_ref or github.ref)";
  return cancelsPullRequestRuns(cancel) ? undefined : "its cancel-in-progress is not true for pull_request";
}

const optsOut = (workflow: Workflow, paths: string[][]): boolean => paths.some((path) => OPT_OUT.test(commentAbove(workflow, path)));

export function newerPushProblems(workflow: Workflow): Problem[] {
  if (!startsOnPush(workflow) || optsOut(workflow, [["on"], ["concurrency"]])) return [];
  const { file } = workflow;
  if (workflow.concurrency !== undefined) {
    const why = concurrencyFault(workflow.concurrency);
    return why === undefined ? [] : [{ rule: "newer-push", file, why }];
  }
  return Object.entries(workflow.jobs).flatMap(([job, { concurrency }]) => {
    const why = optsOut(workflow, [["jobs", job, "concurrency"]]) ? undefined : concurrencyFault(concurrency);
    return why === undefined ? [] : [{ rule: "newer-push" as const, file, job, why }];
  });
}
