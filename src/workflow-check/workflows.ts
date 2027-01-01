/**
 * A repository's workflows as `workflow-check` reads them: the parsed value a rule judges, and the text it was parsed from, which holds the
 * comments a rule asks for.
 */
import { isMap, isScalar, parseDocument, type Document } from "yaml";

export type RuleName = "limit" | "called-limit" | "newer-push" | "end-run" | "write-token";
export type Problem = { rule: RuleName; file: string; job?: string; why: string };
/** `{ path: text }`, the paths relative to the repository's root. */
export type WorkflowTree = Readonly<Record<string, string>>;

export type Step = { uses?: string; name?: string; if?: unknown; with?: Record<string, unknown>; "continue-on-error"?: unknown };
export type Job = {
  name?: string;
  uses?: string;
  if?: unknown;
  needs?: string | string[];
  permissions?: unknown;
  concurrency?: unknown;
  steps?: Step[];
  "timeout-minutes"?: unknown;
  "continue-on-error"?: unknown;
};
export type Workflow = {
  file: string;
  text: string;
  document: Document;
  on: Record<string, unknown>;
  concurrency?: unknown;
  permissions?: unknown;
  jobs: Record<string, Job>;
};

const WORKFLOW_PATH = /^\.github\/workflows\/[^/]+\.ya?ml$/;

export const isWorkflowPath = (path: string): boolean => WORKFLOW_PATH.test(path);

const asRecord = (value: unknown): Record<string, unknown> =>
  (typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {});

/** `on:` in each of its three forms, as a map from event to its filters. */
function eventsOf(on: unknown): Record<string, unknown> {
  if (typeof on === "string") return { [on]: null };
  if (Array.isArray(on)) return Object.fromEntries(on.map((event) => [String(event), null]));
  return asRecord(on);
}

/** Throws on a file that is not a workflow: a file that cannot be read is never a clean one. */
export function parseWorkflow(file: string, text: string): Workflow {
  const document = parseDocument(text);
  if (document.errors.length > 0) throw new Error(`${file} is not YAML: ${document.errors[0].message}`);
  const value = asRecord(document.toJS());
  const jobs = asRecord(value.jobs) as Record<string, Job>;
  if (Object.keys(jobs).length === 0) throw new Error(`${file} has no jobs`);
  return { file, text, document, on: eventsOf(value.on), concurrency: value.concurrency, permissions: value.permissions, jobs };
}

/** The name GitHub shows for a job. */
export const jobName = (id: string, job: Job): string => job.name ?? id;

/** The text from the end of the value at `path` to the end of its line, where a comment beside it stands. */
export function restOfLine({ document, text }: Workflow, path: string[]): string {
  const node = document.getIn(path, true);
  if (!isScalar(node) || !node.range) return "";
  return text.slice(node.range[1]).split("\n")[0];
}

/** The comment lines straight above the key at the end of `path`. */
export function commentAbove({ document, text }: Workflow, path: string[]): string {
  const parent = path.length === 1 ? document.contents : document.getIn(path.slice(0, -1), true);
  if (!isMap(parent)) return "";
  const pair = parent.items.find(({ key }) => isScalar(key) && String(key.value) === path[path.length - 1]);
  if (!pair || !isScalar(pair.key) || !pair.key.range) return "";
  const above = text.slice(0, pair.key.range[0]).split("\n").slice(0, -1).reverse();
  const end = above.findIndex((line) => !line.trim().startsWith("#"));
  return above.slice(0, end === -1 ? above.length : end).join("\n");
}

/** An `if` or expression without its `${{ }}` and with single spaces, so that two spellings of it compare equal. */
export function expressionOf(value: unknown): string {
  return String(value ?? "").trim().replace(/^\$\{\{([\s\S]*)\}\}$/, "$1").replace(/\s+/g, " ").trim();
}
