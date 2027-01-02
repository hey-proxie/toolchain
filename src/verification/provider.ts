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
  /** The files the plan listed for this check. */
  files: FileIdentity[];
};

/** What one run came to, with its paths from the repository's root. */
export type Ran = {
  status: Status;
  reason?: string;
  problem?: Problem;
  signal: NodeJS.Signals | null;
  files: { planned: FileIdentity[]; started: FileIdentity[]; completed: FileIdentity[]; missing: FileIdentity[] };
  tests?: TestCounts;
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
  /** The runs that make up the check, each to be started once. */
  runs: (check: Check, context: { root: string }) => ((request: RunRequest) => Promise<Ran>)[];
};
