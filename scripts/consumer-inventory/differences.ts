/** Where the repositories differ, in four separate lists. A package version is never worked out from a workflow pin (HEY-681). */
import type { Difference, Differences, Manifest, Records, RepositoryRecord } from "./types.ts";
import { SHARED_WORKFLOW, byCodeUnit, isTest, sorted, sortedBy } from "./text.ts";

type Reading = Omit<Difference, "common">;

/** The value most rows of a subject have; of two as common, the higher by code unit, which for versions is the newer more often than not. */
function commonValue(rows: Reading[]): string {
  const counts = new Map<string, number>();
  for (const row of rows) counts.set(row.value, (counts.get(row.value) ?? 0) + 1);
  return [...counts].sort(([a, first], [b, second]) => second - first || byCodeUnit(b, a))[0][0];
}

/** The rows that differ from what most rows of the same subject say. */
function drift(rows: Reading[]): Difference[] {
  const subjects = new Map<string, Reading[]>();
  for (const row of rows) subjects.set(row.subject, [...(subjects.get(row.subject) ?? []), row]);
  const found = [...subjects.values()].flatMap((group) => {
    const common = commonValue(group);
    return group.filter((row) => row.value !== common).map((row) => ({ ...row, common }));
  });
  return sortedBy(found, (row) => [row.subject, row.repository, row.where].join("\0"));
}

const realManifests = (repository: RepositoryRecord): Manifest[] =>
  repository.manifests.filter((manifest) => !manifest.fixture && manifest.toolchain.length > 0);

function versionRows(repositories: RepositoryRecord[]): Reading[] {
  return repositories.flatMap((repository) => realManifests(repository).flatMap((manifest) => manifest.toolchain.flatMap((declared) => {
    const row = { repository: repository.name, where: manifest.path };
    const resolved = declared.resolved?.map((resolution) => resolution.version).join(", ") ?? `not resolved: ${declared.unresolvedReason}`;
    return [
      { ...row, subject: "declared range", value: `${declared.package}@${declared.range}` },
      ...(declared.resolved ? [{ ...row, subject: "resolved version", value: `${declared.package}@${resolved}` }] : []),
    ];
  })));
}

function pinRows(repositories: RepositoryRecord[]): Reading[] {
  return repositories.flatMap((repository) => repository.workflows.flatMap((workflow) => workflow.jobs.flatMap((job) => {
    const call = job.uses ? SHARED_WORKFLOW.exec(job.uses) : null;
    return call ? [{ repository: repository.name, where: `${workflow.file} job ${job.id}`, subject: call[1], value: call[2] }] : [];
  })));
}

/** Settings that a move to one shared interface has to keep or change, one value for each repository. */
function settingsOf(repository: RepositoryRecord): [subject: string, where: string, value: string][] {
  const manifests = realManifests(repository);
  const root = repository.manifests.find((manifest) => manifest.path === "package.json");
  const engines = manifests.map((manifest) => manifest.engines.node ?? "none");
  const configs = repository.uses.filter((use) => use.status === "executed" && use.subpath === "rstest-config" && use.kind === "import" && !isTest(use.file));
  const extendsBase = repository.uses.some((use) => use.kind === "tsconfig-extends" && use.status === "executed");
  return [
    ["dependency kind", "package.json", sorted(manifests.flatMap((manifest) => manifest.toolchain.map((entry) => entry.dependencyKind))).join(", ")],
    ["lockfile", "", repository.lockfiles.join(", ") || "none"],
    ["packageManager", "package.json", root?.packageManager ?? "none"],
    ["engines.node", manifests.map((manifest) => manifest.path).join(", "), sorted(engines).join(", ")],
    ["rstest config", "", configs.map((use) => use.file).join(", ") || "none"],
    ["extends the shared tsconfig base", "", extendsBase ? "yes" : "no"],
  ];
}

function configurationRows(repositories: RepositoryRecord[]): Reading[] {
  return repositories.filter((repository) => realManifests(repository).length > 0).flatMap((repository) =>
    settingsOf(repository).map(([subject, where, value]) => ({ repository: repository.name, where, subject, value })));
}

type Name = Records["exceptions"][number]["difference"];

/** Moves each row a recorded exception covers out of its list and into the intended ones, with the reason. */
function intended(found: Record<Name, Difference[]>, exceptions: Records["exceptions"]): Differences {
  const moved: Differences["intendedExceptions"] = [];
  const keep = (difference: Name): Difference[] => found[difference].filter((row) => {
    const exception = exceptions.find((entry) =>
      entry.repository === row.repository && entry.difference === difference && (entry.subject === undefined || entry.subject === row.subject));
    if (exception) moved.push({ ...row, difference, reason: exception.reason });
    return !exception;
  });
  return {
    packageVersion: keep("package-version"),
    workflowPin: keep("workflow-pin"),
    configuration: keep("configuration"),
    intendedExceptions: moved,
  };
}

export function differences(repositories: RepositoryRecord[], exceptions: Records["exceptions"]): Differences {
  const unexplained = exceptions.find((entry) => !entry.reason?.trim());
  if (unexplained) throw new Error(`the exception for ${unexplained.repository} (${unexplained.difference}) has no reason`);
  return intended({
    "package-version": drift(versionRows(repositories)),
    "workflow-pin": drift(pinRows(repositories)),
    "configuration": drift(configurationRows(repositories)),
  }, exceptions);
}
