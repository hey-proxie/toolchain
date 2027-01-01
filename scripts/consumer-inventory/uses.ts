/** Every use of the toolchain in a repository, each at a file and line of one revision, and what they add up to (HEY-681). */
import ts from "typescript";
import type { Use, UseGroup, UseStatus } from "./types.ts";
import { byCodeUnit, directoryOf, isCode, isDocument, isFixture, isHistoricalFile, isLockfile, isTest, sorted } from "./text.ts";
import { type Found, codeUses, passesOn } from "./uses-code.ts";
import { lineFileUses } from "./uses-lines.ts";

const NAME = "([A-Z0-9_]*(?:TOOLCHAIN_|ALLOW_FOREIGN_RESOLUTION)[A-Z0-9_]*)";
const PROCESS = new RegExp(`process\\.env(?:\\.|\\[["'])${NAME}`);
/** A name held as a constant and read through it, as in `environment[OVERRIDE]`. */
const LITERAL = new RegExp(`["']${NAME}["']`);
const SHELL = new RegExp(`\\$\\{?${NAME}`);
const YAML_KEY = new RegExp(`^\\s*(?:- )?${NAME}\\s*:`);

/** The variable a line reads or sets. In code `${NAME}` is a template, so the shell's form is not looked for there. */
function variableOn(path: string, line: string): string | undefined {
  const forms = isCode(path) ? [PROCESS, LITERAL] : [PROCESS, SHELL, ...(/\.ya?ml$/.test(path) ? [YAML_KEY] : [])];
  return forms.map((form) => form.exec(line)?.[1]).find(Boolean);
}

function environmentUses(path: string, text: string): Found[] {
  return text.split("\n").flatMap((line, index) => {
    const name = variableOn(path, line);
    const comment = /^\s*(#|\/\/|\*)/.test(line);
    return name ? [{ kind: "environment-variable" as const, line: index + 1, subpath: name, comment }] : [];
  });
}

function statusOf(path: string, found: Found): UseStatus {
  if (found.comment || isHistoricalFile(path)) return "historical";
  if (isFixture(path)) return "fixture";
  return isDocument(path) ? "documentation" : "executed";
}

function fileUses(path: string, text: string, declaresToolchain: boolean): Found[] {
  const found = isCode(path) ? codeUses(path, text) : lineFileUses(path, text, declaresToolchain);
  const kept = declaresToolchain ? found : found.filter((use) => use.kind !== "verdict-line");
  return isDocument(path) ? kept : [...kept, ...environmentUses(path, text)];
}

/** The file a relative import of `from` means, among the files there are. */
function target(files: Map<string, string>, from: string, specifier: string): string | null {
  const parts = directoryOf(from).split("/").filter(Boolean);
  for (const part of specifier.split("/")) {
    if (part === "..") parts.pop();
    else if (part !== ".") parts.push(part);
  }
  const path = parts.join("/");
  const source = path.replace(/\.([cm]?)js(x?)$/, ".$1ts$2");
  return [path, source, `${path}.ts`, `${path}.js`, `${path}/index.ts`].find((candidate) => files.has(candidate)) ?? null;
}

/** The imports of a local wrapper: uses of the toolchain at one remove. */
function wrappedUses(files: Map<string, string>, wrappers: Set<string>): Pick<Use, "kind" | "file" | "line" | "subpath" | "via">[] {
  if (wrappers.size === 0) return [];
  return [...files].filter(([path]) => isCode(path)).flatMap(([path, text]) =>
    ts.preProcessFile(text, true, true).importedFiles
      .filter((imported) => imported.fileName.startsWith("."))
      .flatMap((imported) => {
        const via = target(files, path, imported.fileName);
        if (!via || !wrappers.has(via)) return [];
        return [{ kind: "local-wrapper" as const, file: path, line: text.slice(0, imported.pos).split("\n").length, subpath: null, via }];
      }));
}

const keyOf = (use: Use): string => [use.file, String(use.line).padStart(7, "0"), use.kind, use.subpath ?? "", use.via ?? ""].join("\0");

/** The wrappers' own re-exports, and every import of a wrapper. A test is never one. */
function wrapperUses(files: Map<string, string>, uses: Use[], commit: string | null): Use[] {
  const runs = uses.filter((use) => use.status === "executed" && !isTest(use.file));
  const reExports = runs.filter((use) => use.kind === "re-export");
  // Each file is parsed once, however many lines of it import the toolchain.
  const importing = [...new Set(runs.filter((use) => use.kind === "import" && isCode(use.file)).map((use) => use.file))];
  const passing = importing.filter((path) => passesOn(path, files.get(path) as string));
  const wrappers = new Set([...reExports.map((use) => use.file), ...passing]);
  return [
    ...reExports.map((use): Use => ({ ...use, kind: "local-wrapper" })),
    ...wrappedUses(files, wrappers).map((use): Use => ({ ...use, commit, status: "executed" })),
  ];
}

export function readUses(files: Map<string, string>, commit: string | null, declaresToolchain: boolean): Use[] {
  const uses: Use[] = [...files].filter(([path]) => !isLockfile(path)).flatMap(([path, text]) =>
    fileUses(path, text, declaresToolchain).map((found) =>
      ({ kind: found.kind, status: statusOf(path, found), file: path, line: found.line, commit, subpath: found.subpath, via: null })));
  const unique = new Map([...uses, ...wrapperUses(files, uses, commit)].map((use) => [keyOf(use), use]));
  return [...unique.keys()].sort(byCodeUnit).map((key) => unique.get(key) as Use);
}

const GROUPS: [UseGroup, RegExp][] = [
  ["test-config", /^(rstest-config|node-test-shim|register-node-test-alias|merge-child-coverage|lib\/test-memory-cap)$/],
  ["build-presets", /^(rslib-presets|tsconfig\.base\.json)$/],
  ["verdict", /^verdict-reporter$/],
  ["cli-helpers", /^(lib\/cli-flags|lib\/product-home|lib\/npm-cli-executable|js-to-ts)$/],
  ["guard-libraries", /^(lib\/(?!cli-flags|product-home|npm-cli-executable|test-memory-cap).+|layout-check|boundary-check|mjs-ratchet|entries|refusal-owners-are-open)$/],
  ["policy-generation", /^(dependabot-config|dependabot-frozen)$/],
];

/** What a repository uses the toolchain for, from what it EXECUTES: a document or a comment puts it in no group. */
export function useGroups(uses: Use[]): UseGroup[] {
  const executed = uses.filter((use) => use.status === "executed");
  const groups: string[] = GROUPS.filter(([, pattern]) => executed.some((use) => use.kind !== "reusable-workflow" && pattern.test(use.subpath ?? "")))
    .map(([group]) => group);
  if (executed.some((use) => use.kind === "generated-file")) groups.push("policy-generation");
  const calls = executed.some((use) => use.kind === "reusable-workflow");
  if (calls && groups.length === 0) groups.push("workflows-only");
  return sorted(groups) as UseGroup[];
}
