Closes A11-615

`localImports` and `importedNamesFor` of `lib/local-import-closure` now read each file through `blankComments`, a new string-, template-, regex- and JSX-aware blanker exported as `@a11ign/toolchain/lib/blank-comments`. A file holding `const glob = "agent/*";`, then a relative import, then a real `/* the closer */` returned no import before and returns that module now. `stripComments` keeps its regex and its export. Run from the package root; the first line builds `dist/`, which the last two read.

Acceptance:

```bash
pnpm run build
pnpm exec rstest run src/lib/local-import-closure-strings.test.ts src/lib/blank-comments.test.ts src/lib-tier-1.test.ts src/lib-tier-2.test.ts src/entries.test.ts
node -e 'const m = JSON.parse(require("fs").readFileSync("package.json", "utf8")).exports["./lib/blank-comments"]; if (m.default !== "./dist/lib/blank-comments.mjs" || !require("fs").existsSync(m.default)) process.exit(1)'
node --input-type=module -e 'import { mkdtempSync, writeFileSync } from "node:fs"; import { tmpdir } from "node:os"; import { join } from "node:path"; import { localImports, importedNamesFor } from "./dist/lib/local-import-closure.mjs"; const d = mkdtempSync(join(tmpdir(), "a11-615-")); writeFileSync(join(d, "b.ts"), "export const b = 1;\n"); writeFileSync(join(d, "e.ts"), "const glob = \"agent/*\";\nimport { b } from \"./b.ts\";\n/* the closer */\n"); const got = localImports(join(d, "e.ts")); const names = importedNamesFor(join(d, "e.ts"), join(d, "b.ts")); if (got.length !== 1 || got[0] !== join(d, "b.ts") || names.join() !== "b") { console.error(got, names); process.exit(1); }'
node --input-type=module -e 'import { blankComments } from "./dist/lib/blank-comments.mjs"; const t = "const glob = \"agent/*\";\nimport \"./x.ts\";\n/* the closer */"; const out = blankComments(t); if (!out.includes("import \"./x.ts\";") || out.includes("the closer") || out.length !== t.length) process.exit(1);'
```

Each line is self-contained, because the acceptance runner reads one command per line. On the base (`main`), the two `local-import-closure-strings.test.ts` tests for the `/*` in a string fail, the export line fails (no `./lib/blank-comments` entry), and the last two lines fail (the first returns no import; the second has no built module). The unmutated branch passes every line.

Not shown before merge: that the release workflow publishes `@a11ign/toolchain/lib/blank-comments` to npm. That is the ticket's After-merge check, run by a verifier once the release is on npm.
