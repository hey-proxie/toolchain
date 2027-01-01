/**
 * HOW ONE CHECK OF A REAL CONSUMER IS SORTED (HEY-682). The same command runs in the consumer's copy of today and in the copy with the candidate.
 * A red copy of today does not end the comparison for a test run: its failing tests are named in the run record, and one that fails only with the
 * candidate is the candidate's. Where nothing names what failed, a red copy of today can change no result, so the candidate is not run.
 */
export type Difference = {
  kind: "migration-difference" | "harness-difference";
  /** A pattern the candidate's output must match: a difference explains the failure it was written for and no other. */
  says: string;
  reason: string;
  /** The test files that may fail for this reason; a failure in any other file is a regression. */
  only?: string[];
};

export type Outcome = {
  ok: boolean;
  stdout: string;
  output: string;
  /** The tests that failed and how many ran, from the run records; none and zero for a command that writes none. */
  failed: string[];
  tests: number;
};

export type Result =
  | "pass" | "baseline-failure" | "candidate-regression" | Difference["kind"]
  | "inaccessible" | "platform-dependent" | "not run" | "skipped";

export type Row = { check: string; result: Result; detail?: string };

type Comparison = { same?: boolean; difference?: Difference };

type RunRecord = { files?: { testPath: string; errors?: unknown[]; status: string; results?: { fullName: string; status: string }[] }[]; summary?: { tests?: number } };

/** Each failed test as `<file> > <name>`; a file that failed with no failed test of its own (it did not load) as its path. */
export function failedTests(records: RunRecord[]): { failed: string[]; tests: number } {
  const failed = records.flatMap((record) => (record.files ?? []).flatMap((file) => {
    const own = (file.results ?? []).filter((result) => result.status === "fail").map((result) => `${file.testPath} > ${result.fullName}`);
    return file.status === "fail" && (own.length === 0 || (file.errors ?? []).length > 0) ? [file.testPath, ...own] : own;
  }));
  return { failed: [...new Set(failed)].sort(), tests: records.reduce((sum, record) => sum + (record.summary?.tests ?? 0), 0) };
}

/** Whether running the candidate can still change the result. */
export const needsCandidate = (baseline: Outcome): boolean => baseline.ok || baseline.failed.length > 0;

/** What is red only with the candidate, in words; none when it is no worse than today. */
function worse(baseline: Outcome, candidate: Outcome, same: boolean): string[] {
  const fewer = candidate.tests < baseline.tests ? [`${candidate.tests} tests ran, ${baseline.tests} today`] : [];
  if (!candidate.ok) {
    if (baseline.ok) return candidate.failed.length > 0 ? candidate.failed : ["the command is red"];
    // A run that names nothing it failed, where today's does, broke in another way.
    if (candidate.failed.length === 0) return ["the command is red and names no failed test"];
    return [...candidate.failed.filter((test) => !baseline.failed.includes(test)), ...fewer];
  }
  const other = same && baseline.ok && candidate.stdout !== baseline.stdout ? ["the output differs"] : [];
  return [...fewer, ...other];
}

function explains(difference: Difference, candidate: Outcome, found: string[]): boolean {
  if (!new RegExp(difference.says).test(candidate.output)) return false;
  const { only } = difference;
  return only === undefined || found.every((test) => only.some((file) => test === file || test.startsWith(`${file} > `)));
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
