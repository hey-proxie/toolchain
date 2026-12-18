/**
 * A11-690: `localImports` skips a file `blankComments` throws on, with a warning that names it, and goes on with the files beside it. No input still throws (the scan keeps no stack of its own
 * depth), so `blankComments` is replaced here by one that throws for a marked text. This is a file of its own because `rs.mock` replaces the module for the whole file, and the tests of the
 * real module (`blank-comments.test.ts`, `local-import-closure-strings.test.ts`) must keep it.
 */
import { rs } from "@rstest/core";
import assert from "node:assert/strict";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import * as real from "./blank-comments.ts" with { rstest: "importActual" };
import { localImports } from "./local-import-closure.ts";

const MARKER = "THROW-ON-THIS-TEXT";

rs.mock("./blank-comments.ts", () => {
  return {
    ...real,
    blankComments: (text: string, options?: { jsx?: boolean }) => {
      if (text.includes(MARKER)) throw new RangeError("Maximum call stack size exceeded");
      return real.blankComments(text, options);
    },
  };
});

const root = realpathSync(mkdtempSync(join(tmpdir(), "local-import-closure-skip-")));
after(() => rmSync(root, { recursive: true, force: true }));

test("localImports returns nothing for a file blankComments throws on, returns the import of an ordinary file beside it, and warns once, naming the file", async () => {
  const b = join(root, "b.ts");
  const marked = join(root, "marked.ts");
  const ordinary = join(root, "ordinary.ts");
  writeFileSync(b, "export const b = 1;\n");
  writeFileSync(marked, `// ${MARKER}\nimport { b } from "./b.ts";\n`);
  writeFileSync(ordinary, 'import { b } from "./b.ts";\n');
  const warnings: (Error & { code?: string })[] = [];
  const onWarning = (warning: Error): void => void warnings.push(warning);
  process.on("warning", onWarning);
  try {
    assert.deepEqual(localImports(marked), []);
    assert.deepEqual(localImports(ordinary), [b]);
    await new Promise((done) => setImmediate(done));
  } finally {
    process.off("warning", onWarning);
  }
  const skipped = warnings.filter((warning) => warning.code === "A11Y_LOCAL_IMPORTS_SKIPPED");
  assert.equal(skipped.length, 1);
  assert.ok(skipped[0].message.includes(marked), skipped[0].message);
  assert.ok(skipped[0].message.includes("Maximum call stack size exceeded"), skipped[0].message);
});
