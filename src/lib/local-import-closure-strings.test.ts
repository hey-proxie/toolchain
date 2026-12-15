/**
 * A11-615: `localImports` and `importedNamesFor` read a file through `blankComments`, so a `/*` inside a string is no comment and the imports after it
 * are followed. Read through `stripComments`, one regex that cannot tell a string from code, they returned nothing for the same file: the `/*` of
 * `"agent/*"` opened a "comment" that ran to the closer of the real comment below the imports.
 */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { importedNamesFor, localImports, stripComments } from "./local-import-closure.ts";

const root = realpathSync(mkdtempSync(join(tmpdir(), "local-import-closure-strings-")));
after(() => rmSync(root, { recursive: true, force: true }));

/** A directory of its own holding `b.ts` and `entry.ts`, whose text is `entry`. Returns the two paths. */
function project(name: string, entry: string): { entry: string; b: string } {
  const dir = join(root, name);
  mkdirSync(dir);
  writeFileSync(join(dir, "b.ts"), "export const b = 1;\n");
  writeFileSync(join(dir, "entry.ts"), entry);
  return { entry: join(dir, "entry.ts"), b: join(dir, "b.ts") };
}

const GLOB_THEN_IMPORT = 'const glob = "agent/*";\nimport { b } from "./b.ts";\n/* the closer */\nexport const g = [glob, b];\n';

test("localImports follows an import written after a /* in a string", () => {
  const { entry, b } = project("string-opener", GLOB_THEN_IMPORT);
  assert.deepEqual(localImports(entry), [b]);
});

test("importedNamesFor returns the names bound by an import written after a /* in a string", () => {
  const { entry, b } = project("string-opener-names", GLOB_THEN_IMPORT);
  assert.deepEqual(importedNamesFor(entry, b), ["b"]);
});

test("an import inside a real comment is still not followed", () => {
  const { entry, b } = project("commented-import", '// import { b } from "./b.ts";\n/* import { b } from "./b.ts"; */\nexport const c = 1;\n');
  assert.deepEqual(localImports(entry), []);
  assert.deepEqual(importedNamesFor(entry, b), []);
});

test("stripComments keeps its regex: it still blanks from a /* in a string, which is why the walk no longer reads through it", () => {
  const blanked = stripComments(GLOB_THEN_IMPORT);
  assert.ok(!blanked.includes('import { b } from "./b.ts"'), "positive control: the regex blanks the import, the defect the walk no longer has");
  assert.equal(blanked.length, GLOB_THEN_IMPORT.length);
});
