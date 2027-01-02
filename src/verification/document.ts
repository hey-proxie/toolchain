/** The shape of the verification document. `schemas/verification.v1.json` says the same to a reader with no TypeScript. */
import type { Status } from "./status.ts";

export const SCHEMA_VERSION = 1;
export const KINDS = ["capabilities", "doctor", "plan", "result"] as const;
export type Kind = (typeof KINDS)[number];

/** Stable codes: a reader may act on them, and never needs the words of `message`. */
export const PROBLEM_CODES = [
  "TOOL_MISSING", "VERSION_UNSUPPORTED", "WORKER_INTERRUPTED", "POLICY_VIOLATION", "SCRIPT_CALLS_ITSELF", "RUN_LEFT_NO_RECORD",
  "AMBIGUOUS_CONFIG", "CONFIG_MISSING", "OVERRIDE_INVALID", "NOTHING_TO_CHECK", "BASE_NOT_FOUND", "LIST_FAILED", "UNREADABLE_REPOSITORY", "USAGE",
] as const;
export type ProblemCode = (typeof PROBLEM_CODES)[number];

/** One thing wrong, with what to do about it: a sentence and, where one exists, a command. */
export type Problem = { code: ProblemCode; message: string; command?: string; path?: string };

/** Where one setting of the answer came from. */
export type Setting = { setting: string; source: "flag" | "override" | "script" | "default-file" | "default"; value: string; path?: string };

export type Repository = { name: string; commit: string | null; dirty: boolean | null };

export type Prerequisite = { name: string; range?: string; found?: string | null };

/** One check this repository offers: who runs it, over what, what it costs and what it needs. */
export type Check = {
  id: string;
  provider: string;
  /** The package directory the check covers, from the repository's root (`.` for the root). */
  scope: string;
  /** Null when the check has no config file: rstest's defaults apply. */
  config: string | null;
  /** The config is code: reading its test files runs it, so only `--trust-config` does. */
  executableConfig: boolean;
  cost: { testFilesByName: number };
  prerequisites: Prerequisite[];
};

/** A script of the repository that `check` does not run. Named so that a `pass` claims no more than it checked. */
export type Unmanaged = { scope: string; script: string };

export type SelectedFile = { path: string; reason: string };
/** What one check is to run. `files: null` is "not known", never "none", and `reason` then says why. */
export type Selection = { check: string; files: SelectedFile[] | null; reason: string };
export type Exclusion = { path: string; reason: string };
/**
 * What `--changed` chose (HEY-684). In `shadow` mode everything still runs, `wouldSelect` is what `on` would have run, and `missed` names the
 * test files that failed and are not in it.
 */
export type SelectionReport = { mode: "shadow" | "on"; mergeBase: string | null; wouldSelect: Selection[]; missed?: string[] };

export type Stage = { name: string; status: Status; reason?: string; ms?: number };
export type FileIdentity = { path: string; project?: string };
export type Artifact = { kind: string; path: string };
export type TestCounts = { passed: number; failed: number; skipped: number; todo: number };

export type VerificationDocument = {
  schemaVersion: typeof SCHEMA_VERSION;
  kind: Kind;
  toolchain: { version: string };
  repository: Repository;
  configuration: Setting[];
  status: Status;
  /** Why a `skipped` answer was no work to do. */
  reason?: string;
  problems: Problem[];
  checks?: Check[];
  unmanaged?: Unmanaged[];
  mode?: "full" | "changed";
  base?: string | null;
  selected?: Selection[];
  exclusions?: Exclusion[];
  fallbackReasons?: string[];
  selection?: SelectionReport;
  stages?: Stage[];
  resources?: { wallMs: number; maxRssBytes?: number };
  files?: { planned: FileIdentity[]; started: FileIdentity[]; completed: FileIdentity[]; missing: FileIdentity[] };
  /** Test cases, counted apart from files. */
  tests?: TestCounts;
  signal?: string | null;
  artifacts?: Artifact[];
};
