/** Every `package.json` of a repository, at any depth, with what its lockfile resolved for the toolchain (HEY-681). */
import { parse } from "yaml";
import type { Declaration, IndirectVersion, Manifest, RepositoryRecord } from "./types.ts";
import { TOOLCHAIN_PACKAGE, byCodeUnit, directoryOf, isFixture, isLockfile, sorted, sortedBy, sortedRecord } from "./text.ts";
import { type LockReading, readNpmLock, readPnpmLock } from "./lockfiles.ts";

type PackageJson = {
  name?: string;
  private?: boolean;
  packageManager?: string;
  engines?: Record<string, string>;
  workspaces?: unknown;
  overrides?: Record<string, unknown>;
  resolutions?: Record<string, unknown>;
  pnpm?: { overrides?: Record<string, unknown> };
} & Partial<Record<Declaration["dependencyKind"], Record<string, string>>>;

type Lock = { path: string; reading: LockReading | null; reason: string | null };

export type ManifestReading = Pick<RepositoryRecord, "manifests" | "lockfiles" | "indirectVersions" | "workspaceLayout" | "notRead">;

const KINDS: Declaration["dependencyKind"][] = ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"];

function readLock(path: string, text: string): Lock {
  if (path.endsWith("yarn.lock")) return { path, reading: null, reason: `${path} is a yarn lockfile, which this script does not read` };
  try {
    return { path, reading: path.endsWith(".yaml") ? readPnpmLock(path, text) : readNpmLock(path, text), reason: null };
  } catch (error) {
    return { path, reading: null, reason: `${path} could not be parsed: ${(error as Error).message.split("\n")[0]}` };
  }
}

/** The lockfile beside a manifest or the nearest above it that lists the manifest as an importer. */
function resolve(locks: Lock[], manifest: string, name: string): Pick<Declaration, "resolved" | "unresolvedReason"> {
  const directory = directoryOf(manifest);
  const above = locks.filter((lock) => directoryOf(lock.path) === "" || `${directory}/`.startsWith(`${directoryOf(lock.path)}/`));
  if (above.length === 0) return { resolved: null, unresolvedReason: "no lockfile" };
  const found = above.flatMap((lock) => {
    const base = directoryOf(lock.path);
    const importer = directory === base ? "." : directory.slice(base ? base.length + 1 : 0);
    const resolution = lock.reading?.importers.get(importer)?.get(name);
    return resolution ? [resolution] : [];
  });
  if (found.length > 0) return { resolved: sortedBy(found, (resolution) => resolution.lockfile), unresolvedReason: null };
  const reasons = above.map((lock) => lock.reason ?? `${lock.path} does not resolve it for this manifest`);
  return { resolved: null, unresolvedReason: sorted(reasons).join("; ") };
}

function declarations(path: string, json: PackageJson, locks: Lock[]): Declaration[] {
  return KINDS.flatMap((dependencyKind) =>
    Object.entries(json[dependencyKind] ?? {})
      .filter(([name]) => TOOLCHAIN_PACKAGE.test(name))
      .map(([name, range]) => ({ package: name, range, dependencyKind, ...resolve(locks, path, name) })));
}

function overridesOf(json: PackageJson): Record<string, string> {
  const all = { ...json.overrides, ...json.resolutions, ...json.pnpm?.overrides };
  return sortedRecord(Object.fromEntries(Object.entries(all).filter(([key]) => /@[^/]+\/toolchain$/.test(key))));
}

function readManifest(path: string, json: PackageJson, locks: Lock[]): Manifest {
  return {
    path,
    name: json.name ?? null,
    private: json.private === true,
    fixture: isFixture(path),
    packageManager: json.packageManager ?? null,
    engines: sortedRecord(json.engines ?? {}),
    toolchain: sortedBy(declarations(path, json, locks), (entry) => `${entry.package} ${entry.dependencyKind}`),
    overrides: overridesOf(json),
  };
}

function hasWorkspace(files: Map<string, string>): boolean {
  const pnpm = files.get("pnpm-workspace.yaml");
  const root = files.get("package.json");
  try {
    if (pnpm && ((parse(pnpm) as { packages?: string[] } | null)?.packages?.length ?? 0) > 0) return true;
    return Boolean(root && (JSON.parse(root) as PackageJson).workspaces);
  } catch {
    return false; // a manifest that cannot be parsed is reported as unreadable where it is read
  }
}

function layoutOf(files: Map<string, string>, manifests: Manifest[]): ManifestReading["workspaceLayout"] {
  const real = manifests.filter((manifest) => !manifest.fixture);
  if (real.length === 0) return "none";
  if (hasWorkspace(files)) return "workspace";
  return real.length === 1 && real[0].path === "package.json" ? "single" : "nested";
}

function indirectOf(locks: Lock[]): IndirectVersion[] {
  const all = locks.flatMap((lock) => lock.reading?.indirect ?? []);
  const unique = new Map(all.map((entry) => [`${entry.lockfile} ${entry.via} ${entry.package} ${entry.version}`, entry]));
  return [...unique.keys()].sort(byCodeUnit).map((key) => unique.get(key) as IndirectVersion);
}

export function readManifests(files: Map<string, string>): ManifestReading {
  const paths = sorted(files.keys());
  const locks = paths.filter((path) => isLockfile(path) && !isFixture(path)).map((path) => readLock(path, files.get(path) as string));
  const notRead: ManifestReading["notRead"] = locks.flatMap((lock) => (lock.reason ? [{ file: lock.path, reason: lock.reason }] : []));
  const manifests = paths.filter((path) => /(^|\/)package\.json$/.test(path)).flatMap((path) => {
    try {
      return [readManifest(path, JSON.parse(files.get(path) as string) as PackageJson, locks)];
    } catch (error) {
      notRead.push({ file: path, reason: `not valid JSON: ${(error as Error).message.split("\n")[0]}` });
      return [];
    }
  });
  return { manifests, lockfiles: locks.map((lock) => lock.path), indirectVersions: indirectOf(locks), workspaceLayout: layoutOf(files, manifests), notRead };
}
