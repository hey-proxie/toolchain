/**
 * THE `end-run` RULE. A workflow that ends its runs at the first failure has a job `end-<job>` beside every job, and its `gate` has to say why a
 * run was ended. Each condition here is one without which a run either goes on, or an ended run could read green.
 */
import { expressionOf, jobName, type Job, type Problem, type Step, type Workflow } from "./workflows.ts";

export const END_RUN = "hey-proxie/toolchain/actions/end-run";
export const RUN_VERDICT = "hey-proxie/toolchain/actions/run-verdict";
export const GATE_IF =
  "always() && (!cancelled() || (github.actor != 'dependabot[bot]' && github.event.pull_request.head.repo.fork != true))";
const ENDER_PREFIX = "end-";
/** No run is ended early in the merge queue (HEY-680), hence the event; `!cancelled()` keeps a run a newer push took over from being ended. */
const PULL_REQUEST_RUN_IF = "github.event_name == 'pull_request' && !cancelled()";
const GATE = "gate";

/** A job cut at its time limit reads `cancelled`, as a run does that a newer push took over: the condition keeps the second out. */
export const enderIf = (waitedFor: string): string => `${PULL_REQUEST_RUN_IF} && (needs.${waitedFor}.result == 'failure' || needs.${waitedFor}.result == 'cancelled')`;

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

/** The id of the job that `id` ends the run for, when it is an `end-<job>` with the step. */
function waitedForBy(id: string, jobs: Workflow["jobs"]): string | undefined {
  if (!id.startsWith(ENDER_PREFIX) || endRunStep(jobs[id]) === undefined) return undefined;
  const waitedFor = id.slice(ENDER_PREFIX.length);
  return jobs[waitedFor] === undefined ? undefined : waitedFor;
}

type Facts = { jobs: Workflow["jobs"]; mustFinish: string[]; ends: string[] };

const permissionFaults = (job: Job): string[] => (grantsActionsWrite(job) ? [] : ["its permissions lack actions: write, so it cannot cancel the run"]);

function gateFaults(job: Job, { ends }: Facts): string[] {
  const faults = expressionOf(job.if) === GATE_IF ? [] : [`its if is not exactly \`${GATE_IF}\``];
  const verdict = job.steps?.[0];
  if (!isPinned(verdict, RUN_VERDICT)) faults.push(`its first step is not ${RUN_VERDICT}@<full sha>`);
  if (allowedToFail(job) || (verdict !== undefined && allowedToFail(verdict))) faults.push("continue-on-error would let it pass an ended run: neither gate nor its first step may have it");
  if (verdict?.if !== undefined) faults.push("its first step has an if, so an ended run could skip it");
  if (endRunStep(job) !== undefined) faults.push("it carries the end-run step, which gate must not");
  const unheard = ends.filter((id) => ![job.needs].flat().includes(id));
  if (unheard.length > 0) faults.push(`its needs lacks ${unheard.join(", ")}, so it may judge the run before it was ended`);
  return [...faults, ...permissionFaults(job)];
}

/** A step that names fewer jobs would cancel one that the others wait for. */
function mustFinishFaults(step: Step, mustFinish: string[]): string[] {
  const same = namesOf(step.with?.["must-finish"]).sort().join() === mustFinish.join();
  return same ? [] : [`its must-finish differs from another job's: every step names ${mustFinish.join(", ")}`];
}

/** The job holds the token that cancels runs, so it is the step and nothing else: no checkout, no install, no `run`, no other permission. */
function shapeFaults(job: Job, step: Step): string[] {
  const faults = job.steps?.length === 1 ? [] : ["it has a step besides end-run, and a job that may cancel runs does nothing else"];
  if (Object.keys(job.permissions ?? {}).join() !== "actions") faults.push("its permissions are not `actions: write` alone");
  if (!isPinned(step, END_RUN)) faults.push(`its step is not ${END_RUN}@<full sha>`);
  if (step.if !== undefined) faults.push("its end-run step has an if, and in a job that only ends the run that step must always run");
  if (step.name !== undefined) faults.push("its end-run step has a name, by which gate no longer finds it");
  if (allowedToFail(job) || allowedToFail(step)) faults.push("continue-on-error would hide that the run was not ended");
  return faults;
}

function enderFaults(job: Job, waitedFor: string, { jobs, mustFinish }: Facts): string[] {
  const step = endRunStep(job) as Step;
  const name = jobName(waitedFor, jobs[waitedFor]);
  const wanted = mustFinish.includes(name) ? PULL_REQUEST_RUN_IF : enderIf(waitedFor);
  const faults = expressionOf(job.if) === wanted ? [] : [`its if is not exactly \`${wanted}\``];
  if ([job.needs].flat().join() !== waitedFor) faults.push(`its needs is not ${waitedFor} alone`);
  if (step.with?.["failed-job"] !== name) faults.push(`its failed-job is not ${name}`);
  return [...faults, ...shapeFaults(job, step), ...mustFinishFaults(step, mustFinish), ...permissionFaults(job)];
}

function jobFaults([id, job]: [string, Job], facts: Facts): string[] {
  if (isGate([id, job])) return gateFaults(job, facts);
  const waitedFor = waitedForBy(id, facts.jobs);
  if (waitedFor !== undefined) return enderFaults(job, waitedFor, facts);
  if (endRunStep(job) !== undefined) return ["it carries the end-run step, which only a job named end-<job> does"];
  const faults = grantsActionsWrite(job) ? ["it holds actions: write, which only an end-<job> job and gate may"] : [];
  const ender = `${ENDER_PREFIX}${id}`;
  if (allowedToFail(job)) return facts.ends.includes(ender) ? [...faults, `it has continue-on-error, so its failure is allowed and ${ender} must not end the run`] : faults;
  return facts.ends.includes(ender) ? faults : [...faults, `no job ${ender} ends the run for it`];
}

function factsOf({ jobs }: Workflow): Facts {
  const steps = Object.values(jobs).flatMap((job) => endRunStep(job) ?? []);
  return {
    jobs,
    mustFinish: [...new Set(steps.flatMap((step) => namesOf(step.with?.["must-finish"])))].sort(),
    ends: Object.keys(jobs).filter((id) => waitedForBy(id, jobs) !== undefined),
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
