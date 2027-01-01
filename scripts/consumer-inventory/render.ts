/** The inventory as Markdown: the tables a person reads. Every observation is also in the JSON (HEY-681). */
import type { Difference, Inventory, RepositoryRecord, Use } from "./types.ts";
import { sorted } from "./text.ts";

const cell = (value: string): string => value.replaceAll("|", "\\|").replaceAll("\n", " ") || "-";

function table(head: string[], rows: string[][]): string[] {
  if (rows.length === 0) return ["None.", ""];
  return [`| ${head.join(" | ")} |`, `|${head.map(() => " --- |").join("")}`, ...rows.map((row) => `| ${row.map(cell).join(" | ")} |`), ""];
}

const short = (commit: string | null): string => commit?.slice(0, 7) ?? "-";

function link(repository: RepositoryRecord, file: string, line: number): string {
  const label = `${file}:${line}`;
  return repository.commit ? `[${label}](https://github.com/${repository.name}/blob/${repository.commit}/${file}#L${line})` : label;
}

function repositoriesSection({ repositories }: Inventory): string[] {
  return ["## Repositories", "", ...table(
    ["Repository", "State", "Commit", "Default branch", "Roles", "Layout", "Lockfiles", "Use groups", "Rollout"],
    repositories.map((repository) => [
      repository.name, repository.state, short(repository.commit), repository.defaultBranch ?? "-", repository.roles.join(", "),
      repository.state === "read" ? repository.workspaceLayout : "-", repository.lockfiles.join(", "), repository.useGroups.join(", "),
      `${repository.rollout.included ? "yes" : "no"}: ${repository.rollout.reason}`,
    ]))];
}

const declaring = (inventory: Inventory) => inventory.repositories.flatMap((repository) =>
  repository.manifests.filter((manifest) => !manifest.fixture && manifest.toolchain.length > 0).map((manifest) => ({ repository, manifest })));

function countsSection(inventory: Inventory): string[] {
  const found = declaring(inventory);
  const ranges = found.flatMap(({ manifest }) => manifest.toolchain.map((entry) => `${entry.package}@${entry.range}`));
  const calling = (shared: string): number => inventory.repositories.filter((repository) =>
    repository.uses.some((use) => use.status === "executed" && use.kind === "reusable-workflow" && use.subpath === shared)).length;
  const owners = sorted(found.map(({ repository }) => repository.name.split("/")[0]));
  const states = sorted(inventory.repositories.map((repository) => repository.state));
  return ["## Counts", "",
    `- Repositories: ${inventory.repositories.length} (${states.map((state) => `${inventory.repositories.filter((repository) => repository.state === state).length} ${state}`).join(", ")})`,
    `- Repositories that declare the toolchain: ${new Set(found.map(({ repository }) => repository.name)).size}, in ${found.length} manifests`,
    ...owners.map((owner) => {
      const theirs = found.filter(({ repository }) => repository.name.startsWith(`${owner}/`));
      return `- Of them under ${owner}: ${new Set(theirs.map(({ repository }) => repository.name)).size} repositories, ${theirs.length} manifests`;
    }),
    ...sorted(ranges).map((range) => `- Declarations of \`${range}\`: ${ranges.filter((other) => other === range).length}`),
    `- Repositories calling release-per-merge: ${calling("release-per-merge")}`,
    `- Repositories calling changeset-required: ${calling("changeset-required")}`,
    ""];
}

function manifestsSection(inventory: Inventory): string[] {
  const rows = declaring(inventory).flatMap(({ repository, manifest }) => manifest.toolchain.map((entry) => [
    repository.name, manifest.path, entry.package, entry.range, entry.dependencyKind,
    entry.resolved?.map((resolution) => `${resolution.version} (${resolution.lockfile}, importer ${resolution.importer})`).join("; ") ?? `none: ${entry.unresolvedReason}`,
    manifest.packageManager ?? "-", manifest.engines.node ?? "-",
  ]));
  const indirect = inventory.repositories.flatMap((repository) =>
    repository.indirectVersions.map((entry) => [repository.name, entry.lockfile, `${entry.package}@${entry.version}`, entry.via]));
  return ["## Manifests that declare the toolchain", "",
    ...table(["Repository", "Manifest", "Package", "Range", "Kind", "Resolved", "packageManager", "engines.node"], rows),
    "Peer resolutions of each copy are in the JSON.", "",
    "## Indirect versions", "", "Copies another package asks for.", "", ...table(["Repository", "Lockfile", "Copy", "Asked for by"], indirect)];
}

function workflowsSection({ repositories }: Inventory): string[] {
  const calls = repositories.flatMap((repository) => repository.workflows.flatMap((workflow) => workflow.jobs
    .filter((job) => job.uses && !job.uses.startsWith("./"))
    .map((job) => [repository.name, workflow.file, job.id, job.uses as string, job.pin ?? "-", Object.entries(job.with).map(([key, value]) => `${key}=${value}`).join("; ")])));
  const copies = repositories.flatMap((repository) => repository.workflows
    .filter((workflow) => workflow.origin === "local-copy" || workflow.origin === "generated")
    .map((workflow) => [repository.name, workflow.file, workflow.origin, workflow.triggers.join(", ")]));
  const checks = repositories.flatMap((repository) => repository.requiredChecksInFiles.map((entry) => [repository.name, entry.file, entry.contexts.join(", ")]));
  const gates = repositories.flatMap((repository) => repository.releaseGates.map((gate) => [repository.name, gate.file, gate.job, gate.needs.join(", "), gate.with["gate-check"] ?? ""]));
  const dependabot = repositories.flatMap((repository) => (repository.dependabot ? [[
    repository.name, repository.dependabot.generated ? "generated" : "by hand", repository.dependabot.extraConfig ? "yes" : "no",
    repository.dependabot.updates.map((update) => `${update.ecosystem} ${update.directories.join(" ")}`).join("; "),
  ]] : []));
  return ["## Calls of reusable workflows", "", ...table(["Repository", "Workflow", "Job", "Calls", "Pin", "Inputs"], calls),
    "## Local copies and generated workflows", "", ...table(["Repository", "Workflow", "Origin", "Triggers"], copies),
    "## Release gates", "", ...table(["Repository", "Workflow", "Job", "Needs", "gate-check"], gates),
    "## Required checks named in repository files", "", "Branch protection and trust settings were not read: YAML cannot show them.", "",
    ...table(["Repository", "File", "Checks"], checks),
    "## Dependabot config", "", ...table(["Repository", "Written", "Extra config", "Updates"], dependabot)];
}

function differencesSection({ differences }: Inventory): string[] {
  const rows = (list: Difference[]): string[][] => list.map((row) => [row.subject, row.repository, row.where, row.value, row.common]);
  const head = ["Subject", "Repository", "Where", "Value", "Most have"];
  return [
    "## Package version drift", "", ...table(head, rows(differences.packageVersion)),
    "## Workflow pin drift", "", ...table(head, rows(differences.workflowPin)),
    "## Configuration differences", "", ...table(head, rows(differences.configuration)),
    "## Intended exceptions", "",
    ...table(["Subject", "Repository", "Where", "Value", "Reason"], differences.intendedExceptions.map((row) => [row.subject, row.repository, row.where, row.value, row.reason])),
  ];
}

function constraintsSection({ constraints }: Inventory): string[] {
  const holding = { true: "yes", false: "NO: the line changed", null: "not read" };
  return ["## Constraints the later phases must keep", "",
    ...table(["Repository", "Where", "Constraint", "Line still there"], constraints.map((entry) =>
      [entry.repository, `${entry.file}:${entry.line}`, entry.constraint, holding[`${entry.holds}`]]))];
}

function referenceSection({ referenceDifferences }: Inventory): string[] {
  if (!referenceDifferences) return [];
  return ["## Differences from the reference snapshot", "",
    ...table(["Repository", "Subject", "Snapshot", "This scan", "Cause"], referenceDifferences.map((row) => [row.repository, row.subject, row.reference, row.found, row.cause]))];
}

/** Executed uses, one line for each kind and export; comments, changelogs and documents are counted, not listed. */
function usesSection(repository: RepositoryRecord): string[] {
  if (repository.uses.length === 0) return [];
  const executed = repository.uses.filter((use) => use.status === "executed");
  const label = (use: Use): string => [use.kind, use.subpath ?? (use.via ? `via ${use.via}` : "")].filter(Boolean).join(" ");
  const count = (status: Use["status"]): number => repository.uses.filter((use) => use.status === status).length;
  return [`### ${repository.name}`, "",
    `${executed.length} executed, ${count("documentation")} in documents, ${count("historical")} historical, ${count("fixture")} in test fixtures.`, "",
    ...sorted(executed.map(label)).map((name) => {
      const found = executed.filter((use) => label(use) === name);
      const more = found.length > 3 ? ` and ${found.length - 3} more` : "";
      return `- ${name} (${found.length}): ${found.slice(0, 3).map((use) => link(repository, use.file, use.line)).join(", ")}${more}`;
    }), ""];
}

export function renderMarkdown(inventory: Inventory): string {
  const notRead = inventory.repositories.flatMap((repository) => repository.notRead.map((entry) => [repository.name, entry.file, entry.reason]));
  return ["# Toolchain consumers", "", "Written by `scripts/consumer-inventory.ts`. Do not edit by hand.", "",
    ...countsSection(inventory), ...repositoriesSection(inventory), ...manifestsSection(inventory), ...workflowsSection(inventory),
    ...differencesSection(inventory), ...constraintsSection(inventory), ...referenceSection(inventory),
    "## Files listed and not read", "", ...table(["Repository", "File", "Reason"], notRead),
    "## Executed uses", "", ...inventory.repositories.flatMap(usesSection),
  ].join("\n");
}
