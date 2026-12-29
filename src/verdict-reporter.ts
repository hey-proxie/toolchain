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
 * so a hung test file read as a pass. The missing files are those that started and have no result and, in a run a signal ended,
 * those the bundler had (`createPlannedFiles`, all of them before the first worker starts) with no result. A run that ends on its
 * own has a result for every file rstest selected, and the bundler's list can hold more than it selected (`--changed`,
 * `--related`, `--onlyFailures`), so it is not read then.
 *
 * THE EXIT CODE is changed in one case: a run with a missing file, or one a signal ended, never exits 0. Otherwise it is
 * rstest's: a run with no test file already exits 1, and whether a run of only skips should is not this file's decision.
 * A run killed outright (SIGKILL) calls no reporter, so it prints no line at all: its reader takes that as red.
 */
import { constants } from "node:os";
import { isAbsolute, matchesGlob, relative, resolve } from "node:path";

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
type ProjectConfig = { name?: string; include?: string[]; includeSource?: string[]; setupFiles?: string[] | string; globalSetup?: string[] | string };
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

/** What one environment's bundle holds, and the project's root its patterns and setup files are read from. */
type Bundle = { root: string; paths: string[] };
/** What one project's config says of which bundled files are test files. */
type Selection = { include?: string[]; setup: string[] };

/**
 * ONE PER PROCESS, not per plugin: a project kept in its own directory or config file calls `defineToolchainConfig` itself, and
 * the root config's reporter must see its files. Each bundler instance empties `bundles` as it starts, so that the build rstest
 * makes only to find the files `--changed` or `--related` reach leaves nothing behind for the run's own.
 */
const bundles = new Map<string, Bundle>();
const selections = new Map<string, Selection>();

const listOf = (value: string[] | string | undefined): string[] => (value === undefined ? [] : [value].flat());

/** A project split by `@rstest-environment` comments runs as `<name>-environment-<n>`. */
const selectionOf = (environment: string): Selection | undefined =>
  selections.get(environment) ?? selections.get(environment.replace(/-environment-\d+$/, ""));

/** The bundled files that are test files: those matching the project's `include`, less its setup files, which never have a result. */
function testFilesOf(environment: string, { root, paths }: Bundle, include: string[]): string[] {
  const { include: patterns = include, setup = [] } = selectionOf(environment) ?? {};
  const excluded = new Set(setup.map((path) => resolve(root, path)));
  const matches = (path: string, pattern: string): boolean =>
    matchesGlob(isAbsolute(pattern) ? path : relative(root, path), pattern.replace(/^\.\//, ""));
  return paths.filter((path) => !excluded.has(resolve(path)) && patterns.some((pattern) => matches(path, pattern)));
}

function rememberSelection({ name = DEFAULT_PROJECT, include, includeSource, setupFiles, globalSetup }: ProjectConfig): void {
  selections.set(environmentOf(name), {
    include: include && [...include, ...listOf(includeSource)],
    setup: [...listOf(setupFiles), ...listOf(globalSetup)],
  });
}

function recordBundle({ name, config }: Environment, entries: Entries | undefined): void {
  const paths = Object.values(entries ?? {}).filter((path): path is string => typeof path === "string");
  bundles.set(name, { root: config.root, paths });
}

/**
 * THE FILES A RUN IS TO DO, read from the bundler's entries, which rstest makes before any worker starts, after its file filters and
 * its `--shard`. The entries also hold `setupFiles` and `globalSetup`, so an entry counts only when `testFilesOf` says it is a
 * test file, by the project's own `include` (the config's where rstest does not tell a plugin the project's).
 */
export function createPlannedFiles({ include }: { include: string[] }): PlannedFiles {
  return {
    plugin: {
      name: "toolchain:planned-files",
      setup(api) {
        bundles.clear();
        api.useExposed("rstest")?.modifyRstestConfig?.(rememberSelection);
        api.modifyRspackConfig((config, { environment }) => {
          const { entry } = config;
          if (typeof entry !== "function") return recordBundle(environment, entry as Entries | undefined);
          // Watch mode: the entries are read again at each build.
          config.entry = async () => {
            const entries = await (entry as () => Promise<Entries>)();
            recordBundle(environment, entries);
            return entries;
          };
        });
      },
    },
    list: () => [...bundles].flatMap(([environment, bundle]) =>
      testFilesOf(environment, bundle, include).map((path): [string, string] => [environment, path])),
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
      const signal = signalOf(proc.exitCode);
      const expected = signal ? (planned?.list() ?? []) : [];
      const missing = missingFiles([...expected, ...started.splice(0)], run.results, root);
      const unfinished = missing.length > 0 || signal !== undefined;
      if (unfinished && !proc.exitCode) proc.exitCode = 1;
      if (quietWhenComplete && !unfinished) return;
      write(`${verdictLine({ ...run, missing, signal })}${hint ? ` -- ${hint}` : ""}\n`);
    },
  };
}
