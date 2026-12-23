`blankComments` with `jsx: true` read `if(<a>{)` or `if(<a<)` repeated in quadratic time (HEY-307). A reading is now kept as dependent on the parentheses around it only if it closed one with a `)` that may decide the next token (a `/`, `!` or `<`). Output is unchanged.

Acceptance:

```bash
pnpm run build
pnpm exec rstest run src/lib/blank-comments src/lib/local-import-closure
pnpm run typecheck
```
