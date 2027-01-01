/**
 * THE `end-run` RULE. A workflow that ends its runs at the first failure has to do so from every job, and its `gate` has to say why a run was
 * ended. Each condition here is one without which a run either goes on, or an ended run could read green.
 */
import { expressionOf, jobName, type Job, type Problem, type Step, type Workflow } from "./workflows.ts";

export const END_RUN = "hey-proxie/toolchain/actions/end-run";
export const RUN_VERDICT = "hey-proxie/toolchain/actions/run-verdict";
export const GATE_IF =
  "always() && (!cancelled() || (github.actor != 'dependabot[bot]' && github.event.pull_request.head.repo.fork != true))";
const STEP_IF = "failure() || cancelled()";
const MUST_FINISH_IF = "always()";
const GATE = "gate";

const isPinned = (step: Step | undefined, action: string): boolean => new RegExp(`^${action}@[0-9a-f]{40}$`).test(step?.uses ?? "");
const isEndRun = (step: Step): boolean => /(^|\/)actions\/end-run(@|$)/.test(step.uses ?? "");
const endRunStep = (job: Job): Step | undefined => job.steps?.find(isEndRun);
const isGate = ([id, job]: [string, Job]): boolean => id === GATE || job.name === GATE;

const namesOf = (value: unknown): string[] => String(value ?? "").split(/[,\n]/).map((name) => name.trim()).filter(Boolean);
const grantsActionsWrite = ({ permissions }: Job): boolean => (permissions as { actions?: unknown } | undefined)?.actions === "write";
const allowedToFail = (job: Job | Step): boolean => job["continue-on-error"] !== undefined && job["continue-on-error"] !== false;

function applies({ on, jobs }: Workflow): boolean {
  if (Object.values(jobs).some((job) => endRunStep(job) !== undefined)) return true;
  return ("pull_request" in on || "merge_group" in on) && Object.entries(jobs).some(isGate);
}

/** A token that can cancel runs must not be left in the checkout, where the pull request's own code can read it. */
function keptCredentials({ steps = [] }: Job): string[] {
  const keeps = steps.some((step) => /^actions\/checkout@/.test(step.uses ?? "") && String(step.with?.["persist-credentials"]) !== "false");
  return keeps ? ["a checkout in a job with actions: write lacks persist-credentials: false"] : [];
}

const permissionFaults = (job: Job): string[] =>
  (grantsActionsWrite(job) ? keptCredentials(job) : ["its permissions lack actions: write, so it cannot cancel the run"]);

function gateFaults(job: Job): string[] {
  const faults = expressionOf(job.if) === GATE_IF ? [] : [`its if is not exactly \`${GATE_IF}\``];
  const verdict = job.steps?.[0];
  if (!isPinned(verdict, RUN_VERDICT)) faults.push(`its first step is not ${RUN_VERDICT}@<full sha>`);
  if (allowedToFail(job) || (verdict !== undefined && allowedToFail(verdict))) faults.push("continue-on-error would let it pass an ended run: neither gate nor its first step may have it");
  if (verdict?.if !== undefined) faults.push("its first step has an if, so an ended run could skip it");
  if (endRunStep(job) !== undefined) faults.push("it carries the end-run step, which gate must not");
  return [...faults, ...permissionFaults(job)];
}

/** The job that ends the run for a called workflow's job, which cannot carry the step itself. */
function enderFaults(job: Job, step: Step, mustFinish: string[]): string[] {
  const faults = expressionOf(job.if) === "failure()" ? [] : ["it names failed-job, so its if must be `failure()`"];
  if (!isPinned(step, END_RUN)) faults.push(`its step is not ${END_RUN}@<full sha>`);
  if (step.if !== undefined) faults.push("its end-run step has an if, and in a job that only ends the run that step must always run");
  if (step.name !== undefined) faults.push("its end-run step has a name, by which gate no longer finds it");
  if (![job.needs].flat().includes(String(step.with?.["failed-job"]))) faults.push("its needs lacks the job it names in failed-job");
  return [...faults, ...mustFinishFaults(step, mustFinish), ...permissionFaults(job)];
}

/** A step that names fewer jobs would cancel one that the others wait for. */
function mustFinishFaults(step: Step, mustFinish: string[]): string[] {
  const same = namesOf(step.with?.["must-finish"]).sort().join() === mustFinish.join();
  return same ? [] : [`its must-finish differs from another job's: every step names ${mustFinish.join(", ")}`];
}

function stepFaults(job: Job, step: Step, mustFinish: boolean): string[] {
  const faults: string[] = [];
  if (!isPinned(step, END_RUN)) faults.push(`its last step is not ${END_RUN}@<full sha>`);
  if (step.name !== undefined) faults.push("its end-run step has a name, by which gate no longer finds it");
  const wanted = mustFinish ? MUST_FINISH_IF : STEP_IF;
  if (expressionOf(step.if) !== wanted) faults.push(`its end-run step's if is not exactly \`${wanted}\``);
  const limit = step.with?.["limit-minutes"];
  if (limit !== job["timeout-minutes"]) {
    faults.push(`limit-minutes is ${JSON.stringify(limit)} and timeout-minutes is ${JSON.stringify(job["timeout-minutes"])}: they must be equal`);
  }
  return faults;
}

type Facts = { mustFinish: string[]; ended: Set<string> };

function jobFaults([id, job]: [string, Job], { mustFinish, ended }: Facts): string[] {
  const step = endRunStep(job);
  if (isGate([id, job])) return gateFaults(job);
  if (allowedToFail(job)) return step === undefined ? [] : ["it has continue-on-error, so its failure is allowed and it must not end the run"];
  if (job.uses !== undefined) {
    return ended.has(id) ? [] : ["it calls a workflow, so a job with `needs: " + id + "`, `if: failure()` and end-run's `failed-job: " + id + "` must end the run for it"];
  }
  if (step?.with?.["failed-job"] !== undefined) return enderFaults(job, step, mustFinish);
  if (step === undefined || job.steps?.at(-1) !== step) return ["its last step is not end-run"];
  const named = mustFinish.includes(jobName(id, job));
  return [...stepFaults(job, step, named), ...mustFinishFaults(step, mustFinish), ...permissionFaults(job)];
}

function factsOf({ jobs }: Workflow): Facts {
  const steps = Object.values(jobs).flatMap((job) => endRunStep(job) ?? []);
  return {
    mustFinish: [...new Set(steps.flatMap((step) => namesOf(step.with?.["must-finish"])))].sort(),
    ended: new Set(steps.flatMap((step) => namesOf(step.with?.["failed-job"]))),
  };
}

export function endRunProblems(workflow: Workflow): Problem[] {
  if (!applies(workflow)) return [];
  const facts = factsOf(workflow);
  const names = Object.entries(workflow.jobs).map(([id, job]) => jobName(id, job));
  const unknown = facts.mustFinish.filter((name) => !names.includes(name))
    .map((name) => ({ rule: "end-run" as const, file: workflow.file, why: `must-finish names ${name}, which is no job of this workflow` }));
  const perJob = Object.entries(workflow.jobs).flatMap((entry) =>
    jobFaults(entry, facts).map((why) => ({ rule: "end-run" as const, file: workflow.file, job: entry[0], why })));
  return [...unknown, ...perJob];
}
