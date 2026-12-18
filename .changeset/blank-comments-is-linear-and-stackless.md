---
"@hey-proxie/toolchain": patch
---

`blankComments` reads a long line, a run of unclosed JSX elements and a run of unclosed `/*` in linear time, and reads `${` and JSX braces nested 20,000 deep without a RangeError: its scan is a loop over an explicit stack. `localImports` skips a file `blankComments` throws on, with a warning (code `A11Y_LOCAL_IMPORTS_SKIPPED`), and goes on with the walk. The output of `blankComments` does not change.
