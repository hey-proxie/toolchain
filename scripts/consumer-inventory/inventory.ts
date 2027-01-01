/** The whole inventory from the repositories collected: the same sources and records give the same bytes (HEY-681). */
import type { Constraint, Inventory, Records, Reference, RepositorySource } from "./types.ts";
import { sortedBy } from "./text.ts";
import { readRepository, withScope } from "./repository.ts";
import { differences } from "./differences.ts";
import { referenceDifferences } from "./reference.ts";

/** Whether the line a constraint cites still says what it quotes: `null` when the repository was not read. */
function holds(constraint: Constraint, sources: Map<string, RepositorySource>): boolean | null {
  const source = sources.get(constraint.repository);
  if (source?.state !== "read") return null;
  return source.files.get(constraint.file)?.split("\n")[constraint.line - 1]?.includes(constraint.contains) ?? false;
}

export type Settings = { records: Records; outOfScope: Map<string, string>; reference: Reference | null };

export function inventoryOf(collected: RepositorySource[], { records, outOfScope, reference }: Settings): Inventory {
  const sources = new Map(sortedBy(collected, (source) => source.name).map((source) => [source.name, withScope(source, outOfScope)]));
  const repositories = [...sources.values()].map((source) => readRepository(source, (name) => sources.get(name)));
  return {
    schema: 1,
    repositories,
    differences: differences(repositories, records.exceptions),
    constraints: sortedBy(records.constraints, (entry) => `${entry.repository}\0${entry.file}\0${String(entry.line).padStart(7, "0")}`)
      .map((constraint) => ({ ...constraint, holds: holds(constraint, sources) })),
    referenceDifferences: reference ? referenceDifferences(reference, repositories) : null,
  };
}
