---
"@hey-proxie/toolchain": patch
---

`localImports` and `importedNamesFor` of `@a11ign/toolchain/lib/local-import-closure` follow an import written after a `/*` inside a string (A11-615). They blanked comments with `stripComments`, one regex that cannot tell a string from code: `const glob = "agent/*";` opened a "comment" that ran to the next real closer, and every import between them was blanked, so the walk reported a closure that was too small. They now read through a new export, `@a11ign/toolchain/lib/blank-comments` (`blankComments`, and `isJsxFile` for the `jsx` option), a scanner that reads strings, template literals, regex literals and JSX and keeps every offset and line number. `stripComments` keeps its regex and its export.
