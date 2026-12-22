Closes HEY-270

`blankComments` with `jsx: true` remembers where a `{` closes and the comments inside it, so nested elements closed by the wrong name are read in linear time. Output is unchanged.

Acceptance:

```bash
pnpm install --frozen-lockfile
pnpm run build
pnpm exec rstest run src/lib/blank-comments src/lib/local-import-closure
pnpm run typecheck
```
