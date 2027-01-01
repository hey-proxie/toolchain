/** The scan beside a snapshot taken by hand: every difference, with its cause (HEY-681). */
import type { Reference, ReferenceDifference, RepositoryRecord } from "./types.ts";
import { SHARED_WORKFLOW, sorted, sortedBy } from "./text.ts";

type Recorded = Reference["repositories"][number];

const declaredIn = (repository: RepositoryRecord): Record<string, string> =>
  Object.fromEntries(repository.manifests.filter((manifest) => !manifest.fixture)
    .flatMap((manifest) => manifest.toolchain.map((entry) => [manifest.path, entry.range])));

function callsIn(repository: RepositoryRecord): Record<string, string[]> {
  const calls = repository.workflows.map((workflow): [string, string[]] =>
    [workflow.file, sorted(workflow.jobs.flatMap((job) => (job.uses && SHARED_WORKFLOW.test(job.uses) ? [job.uses] : [])))]);
  return Object.fromEntries(calls.filter(([, uses]) => uses.length > 0));
}

/** Why a value differs: the repository moved, or the snapshot did not look there, or nothing here explains it. */
function causeOf(recorded: Recorded, found: RepositoryRecord, onlyFound: boolean): string {
  if (recorded.commit !== found.commit) return `the repository moved: ${recorded.commit?.slice(0, 7)} then, ${found.commit?.slice(0, 7) ?? "no commit"} now`;
  if (onlyFound) return "same commit: the snapshot read only selected files";
  return "unexplained: same commit as the snapshot";
}

function compare(recorded: Recorded, found: RepositoryRecord, then: Record<string, string>, now: Record<string, string>): ReferenceDifference[] {
  return sorted([...Object.keys(then), ...Object.keys(now)]).filter((subject) => then[subject] !== now[subject]).map((subject) => ({
    repository: recorded.name,
    subject,
    reference: then[subject] ?? "not listed",
    found: now[subject] ?? "not found",
    cause: causeOf(recorded, found, then[subject] === undefined),
  }));
}

const joined = (calls: Record<string, string[]>): Record<string, string> =>
  Object.fromEntries(Object.entries(calls).map(([file, uses]) => [file, sorted(uses).join(", ")]));

function againstRepository(recorded: Recorded, found: RepositoryRecord | undefined): ReferenceDifference[] {
  if (found?.state !== "read") {
    const known = recorded.commit === null && found !== undefined;
    return known ? [] : [{ repository: recorded.name, subject: "repository", reference: "listed", found: found?.state ?? "not in this scan", cause: found?.reason ?? "not supplied to this scan" }];
  }
  const moved = recorded.commit === found.commit ? [] : [{
    repository: recorded.name, subject: "commit", reference: recorded.commit ?? "none", found: found.commit ?? "none",
    cause: "new commits on the default branch since the snapshot",
  }];
  return [
    ...moved,
    ...compare(recorded, found, recorded.manifests, declaredIn(found)),
    ...compare(recorded, found, joined(recorded.workflows), joined(callsIn(found))),
  ];
}

export function referenceDifferences(reference: Reference, repositories: RepositoryRecord[]): ReferenceDifference[] {
  const byName = new Map(repositories.map((repository) => [repository.name, repository]));
  const listed = new Set(reference.repositories.map((repository) => repository.name));
  const unlisted = repositories.filter((repository) => !listed.has(repository.name)).map((repository) => ({
    repository: repository.name, subject: "repository", reference: "not listed", found: repository.state,
    cause: "the snapshot did not list it",
  }));
  const compared = reference.repositories.flatMap((recorded) => againstRepository(recorded, byName.get(recorded.name)));
  return sortedBy([...compared, ...unlisted], (row) => `${row.repository}\0${row.subject}`);
}
