/**
 * THE INTERFACE A KIND OF CHECK IMPLEMENTS (HEY-683). `providers.ts` lists them; rstest is the only one until HEY-686 adds the workflow check.
 * Running a check and reading what it did join this interface with `check` itself.
 */
import type { Check, Exclusion, Problem, Setting, SelectedFile, Unmanaged } from "./document.ts";
import type { PackageDir } from "./tree.ts";
import type { Env } from "./redact.ts";

/** What every provider is given: the repository as text. */
export type Scope = { root: string; files: string[]; packages: PackageDir[]; overrides: Record<string, unknown> };

export type Discovered = { checks: Check[]; configuration: Setting[]; problems: Problem[]; unmanaged?: Unmanaged[]; exclusions?: Exclusion[] };

export type Listed = { files: SelectedFile[] | null; reason: string; problem?: Problem };
export type ListRequest = { root: string; env: Env; trustConfig: boolean; reason: string };

export type Provider = {
  id: string;
  /** Reads only: never runs or imports anything of the repository. */
  discover: (scope: Scope) => Discovered;
  /** Whether what `check` needs to run is there. */
  doctor: (check: Check, context: { root: string }) => Problem[];
  /** The files `check` would run. Runs the check's config only when `trustConfig` says so. */
  plan: (check: Check, request: ListRequest) => Listed;
};
