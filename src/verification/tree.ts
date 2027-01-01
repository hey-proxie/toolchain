/**
 * The files of a repository and what its manifests say, read as text only: nothing of the repository is imported or run (HEY-683).
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, matchesGlob } from "node:path";
import { parse } from "yaml";

const NEVER_READ = new Set(["node_modules", ".git", "dist", "coverage", ".rstest"]);

/** Every file under `root`, by its path from it with `/`. */
export function listFiles(root: string): string[] {
  const walk = (directory: string): string[] => readdirSync(join(root, directory), { withFileTypes: true }).flatMap((entry) => {
    const path = directory === "" ? entry.name : `${directory}/${entry.name}`;
    if (entry.isDirectory()) return NEVER_READ.has(entry.name) ? [] : walk(path);
    return [path];
  });
  return walk("").sort();
}

export type Manifest = {
  name?: string;
  scripts?: Record<string, string>;
  workspaces?: string[] | { packages?: string[] };
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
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

/** The root package and the others: the workspace's where there is one, else every nested one that is no fixture. */
export function packageDirs(root: string, files: string[]): PackageDir[] {
  const manifestAt = (dir: string): Manifest => readJson(root, join(dir, "package.json")) as Manifest;
  const dirs = files.filter((path) => path === "package.json" || path.endsWith("/package.json")).map((path) => dirname(path));
  const patterns = dirs.includes(".") ? workspacePatterns(root, files, manifestAt(".")) : [];
  const member = (dir: string): boolean => dir === "." || (patterns.length > 0 ? selected(dir, patterns) : !FIXTURE_DIRECTORY.test(dir));
  return dirs.filter(member).sort().map((dir) => ({ dir, manifest: manifestAt(dir) }));
}

export type PackageManager = "pnpm" | "yarn" | "npm";

export function packageManagerOf(root: string): PackageManager {
  if (existsSync(join(root, "pnpm-lock.yaml"))) return "pnpm";
  return existsSync(join(root, "yarn.lock")) ? "yarn" : "npm";
}
