/**
 * #2541: THE LAST LINE OF AN AGENT SESSION'S RSTEST REPORT, NAMING WHAT RAN AND REFUSING ZERO.
 *
 * rstest's markdown report over a run that matched no test says `"status": "pass"` with `"tests": 0`, exactly as it says
 * it over a run of five thousand (measured 2026-09-25, rstest 0.11.12). `assert-glob-not-empty.mjs` refuses an empty
 * glob before the runner starts, but the direct form every Acceptance and every hand run uses,
 * `npx rstest run --config scripts/rstest/rstest.config.mjs --include <file>`, never goes through it. A session that
 * reads "pass" over zero tests writes "the mutant survived" (#2165), so the line lives in the report itself.
 *
 * "RAN" IS PASSED PLUS FAILED. A skipped or todo test executed nothing, so a run of nothing but skips is refused too,
 * and says how many it skipped. The verdict is DERIVED FROM THE RESULTS rstest hands every reporter, never parsed out of
 * another reporter's text, so it does not depend on which console report precedes it.
 *
 * A FILE WITH NO RESULT IS RED, AND NAMED (HEY-577). A run sent SIGTERM calls this reporter with only the files that finished,
 * so a hung test file read as a pass. The files the run is to do come from the bundler (`createPlannedFiles`), which has them
 * all before the first worker starts; those, and every file that started, less those with a result, are the missing ones.
 *
 * THE EXIT CODE is changed in one case: a run with a missing file, or one a signal ended, never exits 0. Otherwise it is
 * rstest's: a run with no test file already exits 1, and whether a run of only skips should is not this file's decision.
 * A run killed outright (SIGKILL) calls no reporter, so it prints no line at all: its reader takes that as red.
 */
import { constants } from "node:os";
import { isAbsolute, matchesGlob, relative } from "node:path";

/** The variable that gives an agent session rstest's full markdown report again. Named in the verdict line it trims for. */
export const FULL_REPORT_FLAG = "A11Y_RSTEST_FULL_REPORT";

const plural = (count: number, noun: string): string => `${count} ${noun}${count === 1 ? "" : "s"}`;

export type Outcome = { status: string };
/** A test file, known by its project and its path: two projects may run one file. */
export type TestFile = { project?: string; testPath?: string };
/** rstest's `onTestRunEnd` arguments, reduced to what the verdict reads. */
export type RunEnd = { results: (Outcome & TestFile)[]; testResults: Outcome[]; unhandledErrors?: unknown[] };
/** How a run stopped short: the files with no result, as they are to be named, and the signal that ended it. */
export type Unfinished = { missing?: string[]; signal?: string };

/** The most missing files one line names; a whole suite ended early could otherwise print hundreds of paths. */
const NAMED_FILES_CAP = 20;

function namesOf(missing: string[]): string {
  const more = missing.length - NAMED_FILES_CAP;
  return `${missing.slice(0, NAMED_FILES_CAP).join(", ")}${more > 0 ? ` and ${more} more` : ""}`;
}

/** The line of a run with a file that has no result: how many, which, and whatever else is known of the run. */
function missingLine(missing: string[], finished: number,
  { failed, ran, errors, signal }: { failed: number; ran: number; errors: string | false; signal?: string }): string {
  const also = [failed > 0 && `${failed} of ${plural(ran, "test")} failed`, errors, signal && `ended by ${signal}`];
  const total = plural(finished + missing.length, "file");
  const have = missing.length === 1 ? "has" : "have";
  return `VERDICT fail: ${missing.length} of ${total} ${have} no result: ${[namesOf(missing), ...also.filter(Boolean)].join(", ")}`;
}

/** One line, starting `VERDICT`, without the hint. */
export function verdictLine({ results, testResults, unhandledErrors = [], missing = [], signal }: RunEnd & Unfinished): string {
  const count = (status: string): number => testResults.filter((test) => test.status === status).length;
  const failed = count("fail");
  const ran = failed + count("pass");
  const failedFiles = results.filter((file) => file.status === "fail").length;
  const skipped = count("skip") + count("todo");
  const files = plural(results.length, "file");
  const errors = unhandledErrors.length > 0 && plural(unhandledErrors.length, "unhandled error");
  if (missing.length > 0) {
    return missingLine(missing, results.length, { failed, ran, errors, signal });
  }
  if (signal) return `VERDICT fail: the run was ended by ${signal}`;
  if (failed > 0 || failedFiles > 0 || unhandledErrors.length > 0) {
    // A file that fails with no failing test in it (it would not load) is the one a count of tests cannot show.
    const also = [failed === 0 && failedFiles > 0 && `${plural(failedFiles, "file")} failed`, errors].filter(Boolean);
    return `VERDICT fail: ${failed} of ${plural(ran, "test")} failed in ${files}${also.map((part) => `, ${part}`).join("")}`;
  }
  if (ran === 0) return `VERDICT REFUSED: 0 tests run${skipped > 0 ? ` (${skipped} skipped)` : ""}`;
  return `VERDICT pass: ${plural(ran, "test")} in ${files}${skipped > 0 ? ` (${skipped} skipped)` : ""}`;
}

/** rstest's own spelling of a project's name as a bundler environment's (`formatEnvironmentName`, @rstest/core 0.12.6). */
const environmentOf = (project: string): string => project.replace(/[^a-zA-Z0-9\-_$]/g, "_");
const DEFAULT_PROJECT = "rstest";
const keyOf = (environment: string, path: string): string => `${environment}\0${path}`;

type Entries = Record<string, unknown>;
type RspackConfig = { entry?: unknown };
type Environment = { name: string; config: { root: string } };
type ProjectConfig = { name?: string; include?: string[] };
/** The two hooks of an Rsbuild plugin this file uses, typed here so that the package needs no import of the bundler. */
type PluginApi = {
  useExposed: (id: string) => { modifyRstestConfig?: (callback: (config: ProjectConfig) => void) => void } | undefined;
  modifyRspackConfig: (callback: (config: RspackConfig, utils: { environment: Environment }) => void) => void;
};

export type PlannedFiles = {
  /** Goes in the config's `plugins`, and in those of each of its `projects`: rstest does not hand a root's down. */
  plugin: { name: string; setup: (api: PluginApi) => void };
  /** Every file the run is to do, as `[environment, path]`. */
  list: () => [string, string][];
};

/**
 * THE FILES A RUN IS TO DO, read from the bundler's entries, which rstest makes before any worker starts, after its filters and
 * its `--shard`. The entries also hold `setupFiles` and `globalSetup`, which never have a result, so an entry counts only when
 * its path, from its project's root, matches that project's `include` (the config's own where rstest does not tell a plugin).
 */
export function createPlannedFiles({ include }: { include: string[] }): PlannedFiles {
  const planned = new Map<string, string[]>();
  const includes = new Map<string, string[]>();
  const record = ({ name, config }: Environment, entries: Entries): void => {
    // A project split by `@rstest-environment` comments runs as `<name>-environment-<n>`.
    const patterns = includes.get(name) ?? includes.get(name.replace(/-environment-\d+$/, "")) ?? include;
    const isTestFile = (path: string): boolean => patterns.some((pattern) =>
      matchesGlob(isAbsolute(pattern) ? path : relative(config.root, path), pattern.replace(/^\.\//, "")));
    planned.set(name, Object.values(entries).filter((path): path is string => typeof path === "string" && isTestFile(path)));
  };
  return {
    plugin: {
      name: "toolchain:planned-files",
      setup(api) {
        api.useExposed("rstest")?.modifyRstestConfig?.(({ name = DEFAULT_PROJECT, include: own }) => {
          if (own) includes.set(environmentOf(name), own);
        });
        api.modifyRspackConfig((config, { environment }) => {
          const { entry } = config;
          if (typeof entry !== "function") return record(environment, (entry ?? {}) as Entries);
          // Watch mode: the entries are read again at each build.
          config.entry = async () => {
            const entries = (await (entry as () => Promise<Entries>)()) ?? {};
            record(environment, entries);
            return entries;
          };
        });
      },
    },
    list: () => [...planned].flatMap(([environment, paths]) => paths.map((path): [string, string] => [environment, path])),
  };
}

/** The signals rstest ends a run on. It sets the exit code to 128 plus the number before it calls the reporters. */
const ENDING_SIGNALS = ["SIGINT", "SIGTERM", "SIGTSTP"] as const;

const signalOf = (exitCode: unknown): string | undefined =>
  ENDING_SIGNALS.find((signal) => exitCode === 128 + constants.signals[signal]);

/** The files of `expected` with no result, named from `root`; a path two projects run carries its project's name. */
function missingFiles(expected: [string, string][], results: TestFile[], root: string): string[] {
  const done = new Set(results.map(({ project = DEFAULT_PROJECT, testPath = "" }) => keyOf(environmentOf(project), testPath)));
  const all = new Map(expected.map(([environment, path]) => [keyOf(environment, path), { environment, path }]));
  const shared = (path: string): boolean => [...all.values()].filter((file) => file.path === path).length > 1;
  return [...all].filter(([key]) => !done.has(key))
    .map(([, { environment, path }]) => `${relative(root, path)}${shared(path) ? ` (${environment})` : ""}`).sort();
}

export type VerdictReporterOptions = {
  /** Appended to the line, for a report that was trimmed. */
  hint?: string;
  write?: (text: string) => void;
  /** The files the run is to do. Without it only the files that started can be missing. */
  planned?: Pick<PlannedFiles, "list">;
  /** What the missing files are named from. */
  root?: string;
  /** Print only when a file is missing or a signal ended the run: for a run that is no agent's. */
  quietWhenComplete?: boolean;
  /** Where the exit code is read and set. */
  proc?: { exitCode?: number | string | null };
};

/**
 * A reporter that prints the verdict line and nothing else. It must be the LAST reporter in the list: rstest awaits
 * each reporter's `onTestRunEnd` in order, so the line lands after the report and after the json reporter's
 * "JSON report written to" line.
 */
export function createVerdictReporter(
  { hint, write = (text) => process.stdout.write(text), planned, root = process.cwd(), quietWhenComplete = false,
    proc = process }: VerdictReporterOptions = {},
): { onTestFileStart: (file: TestFile) => void; onTestRunEnd: (run: RunEnd) => void } {
  const started: [string, string][] = [];
  return {
    onTestFileStart({ project = DEFAULT_PROJECT, testPath }) {
      if (testPath) started.push([environmentOf(project), testPath]);
    },
    onTestRunEnd(run) {
      const missing = missingFiles([...(planned?.list() ?? []), ...started.splice(0)], run.results, root);
      const signal = signalOf(proc.exitCode);
      const unfinished = missing.length > 0 || signal !== undefined;
      if (unfinished && !proc.exitCode) proc.exitCode = 1;
      if (quietWhenComplete && !unfinished) return;
      write(`${verdictLine({ ...run, missing, signal })}${hint ? ` -- ${hint}` : ""}\n`);
    },
  };
}
