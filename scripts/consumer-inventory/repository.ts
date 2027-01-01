/** One repository's record, from the files a collector handed over (HEY-681). */
import type { RepositoryRecord, RepositorySource } from "./types.ts";
import { isAction, sorted } from "./text.ts";
import { readManifests } from "./manifests.ts";
import { readUses, useGroups } from "./uses.ts";
import { type Lookup, readDependabot, readWorkflows, releaseGates, requiredChecksInFiles } from "./workflows.ts";

const THROWAWAY = /throwaway/i;

function rolesOf(source: RepositorySource, record: Pick<RepositoryRecord, "manifests">): string[] {
  const manifests = record.manifests.filter((manifest) => !manifest.fixture);
  const roles: string[] = [];
  if (manifests.some((manifest) => manifest.name && !manifest.private)) roles.push("publishes-packages");
  if (manifests.length > 0 && roles.length === 0) roles.push("private-package");
  if (manifests.length === 0) roles.push("no-package-manifest");
  if ([...source.files.keys()].some((path) => isAction(path) && !path.includes("/"))) roles.push("github-action");
  if (source.name.endsWith("/.github")) roles.push("shared-defaults");
  return sorted(roles);
}

function rolloutOf(record: Pick<RepositoryRecord, "state" | "reason" | "uses" | "manifests">): RepositoryRecord["rollout"] {
  if (record.state !== "read") return { included: false, reason: record.reason ?? record.state };
  const declares = record.manifests.some((manifest) => !manifest.fixture && manifest.toolchain.length > 0);
  if (declares) return { included: true, reason: "declares the toolchain" };
  if (record.uses.some((use) => use.status === "executed" && use.kind === "reusable-workflow")) {
    return { included: true, reason: "calls a shared workflow" };
  }
  return { included: false, reason: "neither declares the toolchain nor calls its workflows" };
}

/** A throwaway repository is listed and not read: its name says nothing in it is kept. */
export function withScope(source: RepositorySource, outOfScope: Map<string, string>): RepositorySource {
  const reason = outOfScope.get(source.name) ?? (THROWAWAY.test(source.name) ? "a throwaway repository, by its name" : null);
  return source.state === "read" && reason ? { ...source, state: "out-of-scope", reason, files: new Map() } : source;
}

export function readRepository(source: RepositorySource, lookup: Lookup): RepositoryRecord {
  const manifests = readManifests(source.files);
  const declares = manifests.manifests.some((manifest) => !manifest.fixture && manifest.toolchain.length > 0);
  const uses = readUses(source.files, source.commit, declares);
  const workflows = readWorkflows(source, lookup);
  const read = source.state === "read";
  return {
    name: source.name,
    state: source.state,
    reason: source.reason,
    defaultBranch: source.defaultBranch,
    commit: source.commit,
    roles: read ? rolesOf(source, manifests) : [],
    ...manifests,
    notRead: [...source.notRead, ...manifests.notRead],
    uses,
    useGroups: useGroups(uses),
    workflows,
    requiredChecksInFiles: requiredChecksInFiles(source.files),
    releaseGates: releaseGates(workflows),
    dependabot: readDependabot(source.files),
    branchProtection: "not-read",
    trustSettings: "not-read",
    rollout: rolloutOf({ state: source.state, reason: source.reason, uses, manifests: manifests.manifests }),
  };
}
