/**
 * HOW ONE CHECK OF A REAL CONSUMER IS SORTED (HEY-682). The same command runs in the consumer's copy of today and in the copy with the candidate.
 * A red copy of today does not end the comparison for a test run: its failing tests are named in the run record, and one that fails only with the
 * candidate is the candidate's. Where nothing names what failed, a red copy of today can change no result, so the candidate is not run.
 */
import { readStatus } from "../../src/verdict-reporter.ts";

export type Difference = {
  kind: "migration-difference" | "harness-difference";
  /** A pattern each failed test's message must match, or for a command with no records its output: it explains that failure and no other. */
  says: string;
  reason: string;
  /** The test files that may fail for this reason; a failure in any other file is a regression. */
  only?: string[];
};

export type Outcome = {
  ok: boolean;
  stdout: string;
  output: string;
  /** What failed, by name, from the run records or the import probe; none for a command that names nothing. */
  failed: string[];
  /** How many passed, which a skipped test is not; zero for a command that counts nothing. */
  passed: number;
  /** The message of each failed test, by its name. */
  messages?: Record<string, string>;
};

export type Result =
  | "pass" | "baseline-failure" | "candidate-regression" | Difference["kind"]
  | "inaccessible" | "platform-dependent" | "not run" | "skipped";

export type Row = { check: string; result: Result; detail?: string };

type Comparison = { same?: boolean; difference?: Difference };

type Failing = { errors?: { message?: string }[] };
type RunRecord = {
  files?: (Failing & { testPath: string; status: string; results?: (Failing & { fullName: string; status: string })[] })[];
  summary?: { passedTests?: number };
  unhandledErrors?: { message?: string }[];
};

const said = ({ errors = [] }: Failing): string => errors.map((error) => error.message ?? "").join("\n");

/** Each failed test as `<file> > <name>`, a file that failed with no failed test of its own (it did not load) as its path, and each unhandled error. */
function failures(record: RunRecord): [name: string, message: string][] {
  const files = (record.files ?? []).flatMap((file): [string, string][] => {
    const own = (file.results ?? []).filter((result) => readStatus(result.status) === "fail").map((result): [string, string] => [`${file.testPath} > ${result.fullName}`, said(result)]);
    const whole = readStatus(file.status) === "fail" && (own.length === 0 || (file.errors ?? []).length > 0);
    return whole ? [[file.testPath, said(file)], ...own] : own;
  });
  return [...files, ...(record.unhandledErrors ?? []).map((error): [string, string] => [`unhandled error: ${error.message}`, error.message ?? ""])];
}

export function failedTests(records: RunRecord[]): { failed: string[]; passed: number; messages: Record<string, string> } {
  const messages = Object.fromEntries(records.flatMap(failures));
  return { failed: Object.keys(messages).sort(), passed: records.reduce((sum, record) => sum + (record.summary?.passedTests ?? 0), 0), messages };
}

/** Whether running the candidate can still change the result. */
export const needsCandidate = (baseline: Outcome): boolean => baseline.ok || baseline.failed.length > 0;

/** Passing tests the candidate has lost without failing them: skipped, or never collected. */
function lost(baseline: Outcome, candidate: Outcome, newly: string[]): string[] {
  const unexplained = baseline.passed - candidate.passed - newly.length;
  return unexplained > 0 ? [`${candidate.passed} pass, ${baseline.passed} today`] : [];
}

/** What is red only with the candidate, in words; none when it is no worse than today. */
function worse(baseline: Outcome, candidate: Outcome, same: boolean): string[] {
  const newly = candidate.failed.filter((name) => !baseline.failed.includes(name));
  const fewer = lost(baseline, candidate, newly);
  if (!candidate.ok) {
    if (baseline.ok) return candidate.failed.length > 0 ? [...candidate.failed, ...fewer] : ["the command is red"];
    // A run that names nothing it failed, where today's does, broke in another way.
    if (candidate.failed.length === 0) return ["the command is red and names no failed test"];
    return [...newly, ...fewer];
  }
  const other = same && baseline.ok && candidate.stdout !== baseline.stdout ? ["the output differs"] : [];
  return [...fewer, ...other];
}

function explains(difference: Difference, candidate: Outcome, found: string[]): boolean {
  const says = new RegExp(difference.says);
  const messages = candidate.messages ?? {};
  const named = Object.keys(messages).length > 0;
  if (!(named ? found.every((name) => says.test(messages[name] ?? "")) : says.test(candidate.output))) return false;
  const { only } = difference;
  return only === undefined || found.every((name) => only.some((file) => name === file || name.startsWith(`${file} > `)));
}

export function classify(check: Comparison, baseline: Outcome, candidate: Outcome | null): { result: Result; found: string[] } {
  const found = candidate === null ? [] : worse(baseline, candidate, check.same === true);
  if (found.length === 0) return { result: baseline.ok ? "pass" : "baseline-failure", found };
  const { difference } = check;
  const result = difference !== undefined && explains(difference, candidate as Outcome, found) ? difference.kind : "candidate-regression";
  return { result, found };
}

export type Report = { repository: string; commit: string; today: string; supplied: boolean; rows: Row[] };

const cell = (text: string): string => text.replaceAll("|", "\\|").replaceAll("\n", " ");

export function renderReport(reports: Report[]): string {
  const rows = reports.flatMap(({ repository, commit, today, rows: found }) =>
    found.map(({ check, result, detail }) => `| \`${repository}\` | ${commit.slice(0, 7)} | ${today} | ${cell(check)} | ${result} | ${cell(detail ?? "")} |`));
  return ["| Repository | Commit | Today | Check | Result | Detail |", "|---|---|---|---|---|---|", ...rows, ""].join("\n");
}
