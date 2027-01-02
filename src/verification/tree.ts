/**
 * The files of a repository and what its manifests say, read as text only: nothing of the repository is imported or run (HEY-683).
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { gitOutput } from "./repository.ts";
import { dirname, join, matchesGlob } from "node:path";
import { parse } from "yaml";

const NEVER_READ = new Set(["node_modules", ".git", "dist", "coverage", ".rstest"]);

/** What git does not ignore, so that an ignored copy of the repository is no part of it. Empty where git has no list. */
function gitFiles(root: string): string[] {
  const listed = gitOutput(root, ["ls-files", "-z", "--cached", "--others", "--exclude-standard"])?.split("\0") ?? [];
  return listed.filter((path) => path !== "" && !path.split("/").some((part) => NEVER_READ.has(part)) && existsSync(join(root, path)));
}

function walkedFiles(root: string): string[] {
  const walk = (directory: string): string[] => readdirSync(join(root, directory), { withFileTypes: true }).flatMap((entry) => {
    const path = directory === "" ? entry.name : `${directory}/${entry.name}`;
    if (entry.isDirectory()) return NEVER_READ.has(entry.name) ? [] : walk(path);
    return [path];
  });
  return walk("");
}

/** Every file under `root`, by its path from it with `/`. */
export function listFiles(root: string): string[] {
  const listed = gitFiles(root);
  return (listed.length > 0 ? listed : walkedFiles(root)).sort();
}

export type Manifest = {
  name?: string;
  scripts?: Record<string, string>;
  workspaces?: string[] | { packages?: string[] };
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
};
export type PackageDir = { dir: string; manifest: Manifest };

export function readJson(root: string, path: string): unknown {
  try {
    return JSON.parse(readFileSync(join(root, path), "utf8"));
  } catch (cause) {
    throw new Error(`cannot read ${path}: ${cause instanceof Error ? cause.message : String(cause)}`, { cause });
  }
}

function workspacePatterns(root: string, files: string[], { workspaces }: Manifest): string[] {
  if (files.includes("pnpm-workspace.yaml")) {
    const { packages } = (parse(readFileSync(join(root, "pnpm-workspace.yaml"), "utf8")) ?? {}) as { packages?: string[] };
    if (packages) return packages;
  }
  return Array.isArray(workspaces) ? workspaces : (workspaces?.packages ?? []);
}

/** A package kept as test data is no part of the repository's checks. */
const FIXTURE_DIRECTORY = /(?:^|\/)(?:__fixtures__|fixtures|[^/]*\.fixtures)(?:\/|$)/;

function selected(dir: string, patterns: string[]): boolean {
  const matches = (pattern: string): boolean => matchesGlob(dir, pattern.replace(/^\.\//, "").replace(/\/$/, ""));
  return patterns.some((pattern) => !pattern.startsWith("!") && matches(pattern))
    && !patterns.some((pattern) => pattern.startsWith("!") && matches(pattern.slice(1)));
}

export type Packages = { packages: PackageDir[]; unreadable: string[] };

/**
 * The root package and the others: the workspace's where there is one, else every nested one that is no fixture. The root and a workspace's
 * members must be readable; another nested manifest that is not (a template, say) is reported and left out.
 */
export function packageDirs(root: string, files: string[]): Packages {
  const manifestAt = (dir: string): Manifest => readJson(root, join(dir, "package.json")) as Manifest;
  const dirs = files.filter((path) => path === "package.json" || path.endsWith("/package.json")).map((path) => dirname(path));
  const patterns = dirs.includes(".") ? workspacePatterns(root, files, manifestAt(".")) : [];
  const member = (dir: string): boolean => dir === "." || (patterns.length > 0 ? selected(dir, patterns) : !FIXTURE_DIRECTORY.test(dir));
  const found: Packages = { packages: [], unreadable: [] };
  for (const dir of dirs.filter(member).sort()) {
    try {
      found.packages.push({ dir, manifest: manifestAt(dir) });
    } catch (cause) {
      if (dir === "." || patterns.length > 0) throw cause;
      found.unreadable.push(join(dir, "package.json"));
    }
  }
  return found;
}

export type PackageManager = "pnpm" | "yarn" | "npm";

export function packageManagerOf(root: string): PackageManager {
  if (existsSync(join(root, "pnpm-lock.yaml"))) return "pnpm";
  return existsSync(join(root, "yarn.lock")) ? "yarn" : "npm";
}
