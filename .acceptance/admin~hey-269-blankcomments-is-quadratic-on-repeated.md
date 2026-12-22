Closes HEY-269

`blankComments` also skips a `{` or `<` already known to run out inside a control statement's head, where that reading closed no `(` from around it, so repeated unclosed `if(<a>{` and `if(<a<` are read in linear time. Output is unchanged.

Acceptance:

```bash
pnpm install --frozen-lockfile
pnpm run build
pnpm exec rstest run src/lib/blank-comments src/lib/local-import-closure
pnpm run typecheck
```
