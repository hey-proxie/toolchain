/**
 * HEY-686: which part of `src/` may import which. Each file has one area, and an import outside what its area may take fails here. `analysis` takes only itself and `node:` modules, so it loads
 * alone, without an install and without the code that runs tests or makes releases. Release code is in `scripts/`, which nothing in `src/` may reach.
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { posix } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import ts from "typescript";

type Area = "contracts" | "analysis" | "execution" | "verification" | "policy" | "cli";
/** Source files by their path from `src/`. */
type Tree = Readonly<Record<string, string>>;

/** The first row that matches a path names its area. */
const AREAS: readonly (readonly [Area, RegExp])[] = [
  ["contracts", /^verification\/(document|status|reader|run-record)\.ts$/],
  ["analysis", /^lib\/(blank-comments|source-text|local-import-closure|walk-scope-declaration|walk-scope-discovery|fixture-symbols)\.ts$/],
  ["execution", /^(lib\/|(rstest-config|rslib-presets|entries|verdict-reporter|planned-files|node-test-shim|register-node-test-alias|merge-child-coverage)\.ts$)/],
  ["verification", /^(verification\.ts$|verification\/)/],
  ["policy", /^(workflow-check(\.ts$|\/)|(layout-check|boundary-check|mjs-ratchet|js-to-ts|refusal-owners-are-open|dependabot-[\w-]+)\.ts$)/],
  ["cli", /^toolchain-cli\.ts$/],
];

const MAY_IMPORT: Readonly<Record<Area, readonly Area[]>> = {
  contracts: ["contracts"],
  analysis: ["analysis"],
  execution: ["contracts", "analysis", "execution"],
  verification: ["contracts", "analysis", "execution", "verification"],
  policy: ["analysis", "execution", "policy"],
  cli: ["contracts", "verification", "cli"],
};

const areaOf = (path: string): Area | undefined => AREAS.find(([, pattern]) => pattern.test(path))?.[0];

/** What `node` names to load, where it is an import of any form: declarations, `export … from`, `import()`, `require()` and `import("x").T`. */
function specifierOf(node: ts.Node): ts.Node | undefined {
  if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) return node.moduleSpecifier;
  if (ts.isExternalModuleReference(node)) return node.expression;
  if (ts.isImportTypeNode(node)) return ts.isLiteralTypeNode(node.argument) ? node.argument.literal : undefined;
  if (!ts.isCallExpression(node)) return undefined;
  const loads = node.expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(node.expression) && node.expression.text === "require");
  return loads ? node.arguments[0] : undefined;
}

function importsOf(path: string, text: string): string[] {
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    const specifier = specifierOf(node);
    if (specifier !== undefined && ts.isStringLiteralLike(specifier)) found.push(specifier.text);
    ts.forEachChild(node, visit);
  };
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
  visit(source);
  // `/// <reference path="…">` names a file too, always from the folder of the one that says it.
  return [...found, ...source.referencedFiles.map(({ fileName }) => (fileName.startsWith(".") ? fileName : `./${fileName}`))];
}

/** Why a file of `area` at `path` may not import `specifier`, or null where it may. */
function refusal(path: string, area: Area, specifier: string): string | null {
  if (!specifier.startsWith(".")) {
    if (/^@hey-proxie\/toolchain(\/|$)/.test(specifier)) return "src/ imports its own files by path, not the package";
    if (/^(@[^/]+\/)?atomaut(\/|$)/.test(specifier)) return "nothing in src/ imports atomaut";
    return area === "analysis" && !specifier.startsWith("node:") ? "analysis imports only itself and node: modules" : null;
  }
  const target = posix.join(posix.dirname(path), specifier);
  if (target.startsWith("..")) return "nothing in src/ imports from outside it";
  const targetArea = areaOf(target);
  return targetArea !== undefined && MAY_IMPORT[area].includes(targetArea) ? null : `${area} may import only ${MAY_IMPORT[area].join(", ")}`;
}

function violations(tree: Tree): string[] {
  return Object.entries(tree).flatMap(([path, text]) => {
    const area = areaOf(path);
    if (area === undefined) return [`${path} has no area: add it to a row of AREAS in scripts/module-boundaries.test.ts`];
    return importsOf(path, text).flatMap((specifier) => {
      const why = refusal(path, area, specifier);
      return why === null ? [] : [`${path} imports ${specifier}: ${why}`];
    });
  });
}

function sourceTree(): Tree {
  const src = fileURLToPath(new URL("../src/", import.meta.url));
  const paths = readdirSync(src, { recursive: true, encoding: "utf8" })
    .map((path) => path.replaceAll("\\", "/"))
    .filter((path) => path.endsWith(".ts") && !path.endsWith(".test.ts") && !/\.fixtures\//.test(path));
  return Object.fromEntries(paths.map((path) => [path, readFileSync(`${src}${path}`, "utf8")]));
}

test("every source file has an area and imports only what its area may", () => {
  const tree = sourceTree();
  assert.ok(Object.keys(tree).length > 40, "src/ was not read");
  assert.deepEqual(violations(tree), []);
});

/** One wrong import for each area, and the other ways a tree can be wrong. */
const BROKEN: readonly (readonly [path: string, text: string, named: RegExp])[] = [
  ["verification/status.ts", 'import "../lib/source-text.ts";', /contracts may import only/],
  ["lib/source-text.ts", 'import type { T } from "./git-env.ts";', /analysis may import only/],
  ["lib/git-env.ts", 'export * from "../verification/commands.ts";', /execution may import only/],
  ["verification/commands.ts", 'await import("../layout-check.ts");', /verification may import only/],
  ["layout-check.ts", 'type T = import("./verification/document.ts").T;', /policy may import only/],
  ["toolchain-cli.ts", 'require("./lib/git-env.ts");', /cli may import only/],
  ["lib/blank-comments.ts", 'import ts from "typescript";', /only itself and node: modules/],
  ["entries.ts", 'import "../scripts/clean-consumer.ts";', /from outside it/],
  ["entries.ts", 'import "@hey-proxie/atomaut/board";', /imports atomaut/],
  ["verification/status.ts", 'import g = require("../lib/git-env.ts");', /contracts may import only/],
  ["verification/status.ts", '/// <reference path="../layout-check.ts" />', /contracts may import only/],
  ["verification/status.ts", 'import "@hey-proxie/toolchain/layout-check";', /not the package/],
  ["new-thing.ts", "", /new-thing\.ts has no area/],
];

for (const [path, text, named] of BROKEN) {
  test(`${path} with \`${text}\` is named`, () => {
    const found = violations({ [path]: text });
    assert.equal(found.length, 1);
    assert.match(found[0], named);
  });
}

test("an allowed import of each form is not named", () => {
  const tree = { "lib/local-import-closure.ts": 'import fs from "node:fs";\nimport "./blank-comments.ts";', "toolchain-cli.ts": 'import "./verification/commands.ts";' };
  assert.deepEqual(violations(tree), []);
});
