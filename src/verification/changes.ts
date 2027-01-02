/** What changed since the base (HEY-684): committed, staged, unstaged, untracked and deleted files, asked of git. */
import { realpathSync } from "node:fs";
import { gitOutput, hasRevision } from "./repository.ts";

export type Changes = { mergeBase: string; files: string[] };
/** Why the changes are not known, so that everything is to run. */
export type Unknown = { unknown: "git-failed" | "not-the-repository-root" | "no-base" | "no-merge-base" };

const DEFAULT_BASES = ["origin/HEAD", "origin/main"];

const listed = (output: string): string[] => output.split("\0").filter(Boolean);

/** Paths from the repository's top, both sides of a rename included. */
export function changesSince(root: string, base: string | undefined): Changes | Unknown {
  const top = gitOutput(root, ["rev-parse", "--show-toplevel"]);
  if (top === null) return { unknown: "git-failed" };
  // A change above `root` would be lost.
  if (realpathSync(top) !== realpathSync(root)) return { unknown: "not-the-repository-root" };
  const ref = base ?? DEFAULT_BASES.find((candidate) => hasRevision(root, candidate));
  if (ref === undefined) return { unknown: "no-base" };
  const mergeBase = gitOutput(root, ["merge-base", "HEAD", ref]);
  if (mergeBase === null) return { unknown: "no-merge-base" };
  const tracked = gitOutput(root, ["diff", "--name-only", "--no-renames", "--no-ext-diff", "--ignore-submodules=none", "-z", mergeBase]);
  const untracked = gitOutput(root, ["ls-files", "--others", "--exclude-standard", "-z"]);
  if (tracked === null || untracked === null) return { unknown: "git-failed" };
  return { mergeBase, files: [...new Set([...listed(tracked), ...listed(untracked)])].sort() };
}
