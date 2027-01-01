/** Reading a commit of a repository somebody else wrote: objects only, no hook, no checkout, no network (HEY-681). */
import { execFileSync } from "node:child_process";
import { sandboxGitEnv } from "../../src/lib/git-env.ts";

/** Nothing of the repository's configuration may run a program, and a partial clone may not fetch what it lacks. */
const SAFE = ["-c", "core.hooksPath=/dev/null", "-c", "core.fsmonitor=false", "-c", "core.quotePath=false"];
const LIMIT = 1 << 30;

const environment = (): NodeJS.ProcessEnv => ({ ...sandboxGitEnv(), GIT_NO_LAZY_FETCH: "1", GIT_TERMINAL_PROMPT: "0" });

export function git(directory: string, args: string[]): string {
  return execFileSync("git", [...SAFE, "-C", directory, ...args], { encoding: "utf8", env: environment(), maxBuffer: LIMIT, stdio: ["ignore", "pipe", "pipe"] });
}

export function gitOr(directory: string, args: string[], fallback: string | null): string | null {
  try {
    return git(directory, args).trim();
  } catch {
    return fallback;
  }
}

export type Blob = { path: string; oid: string; size: number };

/** The regular files of a commit: a symbolic link or a submodule is another tree's content. */
export function listBlobs(directory: string, ref: string): Blob[] {
  return git(directory, ["ls-tree", "-r", "-l", "-z", ref]).split("\0").filter(Boolean).flatMap((entry) => {
    const [meta, path] = [entry.slice(0, entry.indexOf("\t")), entry.slice(entry.indexOf("\t") + 1)];
    const [mode, type, oid, size] = meta.split(/\s+/);
    return type === "blob" && mode.startsWith("100") ? [{ path, oid, size: Number(size) }] : [];
  });
}

/** The contents of many blobs from one `cat-file`: a repository can hold thousands. */
export function readBlobs(directory: string, blobs: Blob[]): Map<string, Buffer> {
  const contents = new Map<string, Buffer>();
  if (blobs.length === 0) return contents;
  const output = execFileSync("git", [...SAFE, "-C", directory, "cat-file", "--batch"],
    { input: blobs.map((blob) => `${blob.oid}\n`).join(""), env: environment(), maxBuffer: LIMIT });
  let offset = 0;
  for (const blob of blobs) {
    const start = output.indexOf(10, offset) + 1;
    contents.set(blob.path, output.subarray(start, start + blob.size));
    offset = start + blob.size + 1;
  }
  return contents;
}
