/**
 * THE `write-token` RULE (HEY-680, the ticket's Decision of 2027-01-01). `actions: write` cancels, reruns and dispatches runs. A job that holds it
 * therefore runs none of the repository's code and installs nothing: code of a pull request, or of a new dependency version, would reach the token.
 * An explicit `permissions:` gives it to Dependabot's runs too.
 */
import { resolved, calledWorkflow, type Call } from "./limit-rules.ts";
import type { Job, Problem, Step, Workflow } from "./workflows.ts";

/** What a `run` does that brings in code: an install, a fetch of a tree, or a file of the repository run by name or by an interpreter. */
const RUNS_CODE = [
  // Any use of a package manager or a build tool: each of its commands may run a script or a dependency.
  /\b(npm|npx|pnpm|yarn|bun|bunx|make)\b/,
  /\b(pip3?|gem|cargo|brew|apt|apt-get|go)\s+install\b/,
  /\b(git|gh repo)\s+clone\b/,
  /(^|[\s;&|])\.\/[\w.-]/m,
  /\b(node|tsx|python3?|bash|sh)\s+[\w./-]+\.([cm]?[jt]s|py|sh)\b/,
];

const holdsWrite = (permissions: unknown): boolean =>
  permissions === "write-all" || (permissions as { actions?: unknown } | null | undefined)?.actions === "write";

function stepFault({ uses = "", run }: Step & { run?: string }): string | undefined {
  if (/^actions\/checkout@/.test(uses)) return "a checkout";
  if (uses.startsWith("./")) return "an action of the repository";
  const found = run === undefined ? undefined : RUNS_CODE.find((pattern) => pattern.test(run));
  return found === undefined ? undefined : "a `run` that installs or runs code";
}

const faultsOf = ({ steps = [] }: Job): string[] => [...new Set(steps.flatMap((step) => stepFault(step) ?? []))];

/** The jobs of a called workflow inherit the caller's grant unless they, or their workflow, name permissions of their own. */
async function faultsInCalled(uses: string, call: Call): Promise<string[]> {
  if (call.depth > 10) return [];
  const target = resolved(uses, call.from);
  const called = await calledWorkflow(target, call);
  const found = await Promise.all(Object.entries(called.jobs).map(async ([id, job]) => {
    const own = job.permissions ?? called.permissions;
    if (own !== undefined && !holdsWrite(own)) return [];
    if (job.uses !== undefined) return faultsInCalled(job.uses, { ...call, depth: call.depth + 1, from: target });
    return faultsOf(job).map((fault) => `in its job ${id}: ${fault}`);
  }));
  return found.flat();
}

export async function writeTokenProblems(workflow: Workflow, call: Omit<Call, "depth">): Promise<Problem[]> {
  const found = await Promise.all(Object.entries(workflow.jobs).map(async ([id, job]) => {
    if (!holdsWrite(job.permissions ?? workflow.permissions)) return [];
    const faults = job.uses === undefined ? faultsOf(job) : await faultsInCalled(job.uses, { ...call, depth: 1 });
    return faults.map((fault) => ({ rule: "write-token" as const, file: workflow.file, job: id, why: `it holds actions: write and has ${fault}` }));
  }));
  return found.flat();
}
