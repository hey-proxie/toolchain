`blankComments` with `jsx: true` read wrong-name JSX nesting in quadratic time where its braces opened or closed a `(` around them (HEY-309). Remembered braces now keep how many of those `(` they closed and which they left open, and a skip does the same. Output is unchanged.

Acceptance:

```bash
pnpm run build
pnpm exec rstest run src/lib/blank-comments src/lib/local-import-closure
pnpm run typecheck
```
