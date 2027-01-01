/** Which repository this is, asked of git without letting the checkout's settings run a program (HEY-683). */
import { execFileSync } from "node:child_process";
import { basename } from "node:path";
import { sandboxGitEnv } from "../lib/git-env.ts";
import type { Repository } from "./document.ts";

const QUIET = ["-c", "core.fsmonitor=false", "-c", "core.hooksPath=/dev/null", "--no-optional-locks"];

function git(root: string, args: string[]): string | null {
  try {
    return execFileSync("git", [...QUIET, ...args], { cwd: root, env: sandboxGitEnv(), encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return null;
  }
}

export function repositoryOf(root: string, name: string | undefined): Repository {
  const status = git(root, ["status", "--porcelain"]);
  return { name: name ?? basename(root), commit: git(root, ["rev-parse", "HEAD"]), dirty: status === null ? null : status !== "" };
}

export const hasRevision = (root: string, ref: string): boolean => git(root, ["rev-parse", "--verify", "--quiet", "--end-of-options", `${ref}^{commit}`]) !== null;
