Closes HEY-257

`blankComments` remembers each `{` and `<` from which reading a `.tsx` text reaches its end without closing it, so repeated unclosed `x=<a>{` and `x=<a<` are read in linear time. Output is unchanged.

Acceptance:

```bash
pnpm install --frozen-lockfile
pnpm run build
pnpm exec rstest run src/lib/blank-comments src/lib/local-import-closure
pnpm run typecheck
```
