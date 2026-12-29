/**
 * HEY-577: THE TEST FILES A RUN IS TO DO, as the bundler has them, for the verdict line (`verdict-reporter.ts`) to hold a run that
 * was ended against. rstest hands a reporter only the files that finished, and a file still queued never started.
 */
import { isAbsolute, matchesGlob, relative, resolve } from "node:path";

/** rstest's own spelling of a project's name as a bundler environment's (`formatEnvironmentName`, @rstest/core 0.12.6). */
export const environmentOf = (project: string): string => project.replace(/[^a-zA-Z0-9\-_$]/g, "_");
export const DEFAULT_PROJECT = "rstest";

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
