/**
 * THE INTERFACE A KIND OF CHECK IMPLEMENTS (HEY-683). `providers.ts` lists them; rstest is the only one until HEY-686 adds the workflow check.
 */
import type { Cancel } from "./child.ts";
import type { Artifact, Check, FileIdentity, Problem, Setting, SelectedFile, TestCounts, Unmanaged } from "./document.ts";
import type { Status } from "./status.ts";
import type { PackageDir } from "./tree.ts";
import type { Env } from "./redact.ts";

/** What every provider is given: the repository as text. */
export type Scope = { root: string; files: string[]; packages: PackageDir[]; overrides: Record<string, unknown> };

export type Discovered = { checks: Check[]; configuration: Setting[]; problems: Problem[]; unmanaged?: Unmanaged[] };

export type Listed = { files: SelectedFile[] | null; reason: string; problem?: Problem };
export type ListRequest = { root: string; env: Env; trustConfig: boolean; reason: string };

export type RunRequest = {
  root: string;
  env: Env;
  /** Where the child's stdout goes: 2 when this process's stdout is to hold a document. */
  stdout: 1 | 2;
  cancel: Cancel;
  /** An empty directory for the evidence of this one run. */
  directory: string;
  /** The only test files to run, from the repository's root; the whole suite where there are none. */
  files?: string[];
};

export type Asked = { root: string; env: Env };

/** How a provider helps choose tests by what changed (HEY-684). Runs the check's config, and throws where it cannot answer. */
export type Selector = {
  /** Whether the check's suite can be given only some of its files. */
  narrows: (check: Check, root: string) => boolean;
  /** The test files that reach `path` through the imports of the check. */
  related: (check: Check, asked: Asked, path: string) => string[];
  /** The test files the check's runner takes for changed since `base`, by its own rules. */
  changed: (check: Check, asked: Asked, base: string) => string[];
  /**
   * The same answers asked ahead, without holding the event loop, so that a signal to a run is acted on; it asks no more after one. `all` is
   * every test file of the check. Each throws where its question was not answered.
   */
  ahead: (check: Check, asked: Asked, asks: { paths: string[]; base?: string }, cancel: Cancel) => Promise<Answers>;
};

export type Answers = { all: () => string[]; related: (path: string) => string[]; changed: () => string[] };

/** What one run came to, with its paths from the repository's root. */
export type Ran = {
  status: Status;
  reason?: string;
  problem?: Problem;
  signal: NodeJS.Signals | null;
  files: { planned: FileIdentity[]; started: FileIdentity[]; completed: FileIdentity[]; missing: FileIdentity[] };
  tests?: TestCounts;
  /** The files with a failed test, or that failed themselves. */
  failed?: string[];
  artifacts: Artifact[];
};

export type Provider = {
  id: string;
  /** Reads only: never runs or imports anything of the repository. */
  discover: (scope: Scope) => Discovered;
  /** Whether what `check` needs to run is there. */
  doctor: (check: Check, context: { root: string }) => Problem[];
  /** The files `check` would run. Runs the check's config only when `trustConfig` says so. */
  plan: (check: Check, request: ListRequest) => Listed;
  /** Runs the check's suite, started once. */
  run: (check: Check, request: RunRequest) => Promise<Ran>;
  /** Absent where the provider cannot choose tests: its checks then run whole. */
  selector?: Selector;
};
