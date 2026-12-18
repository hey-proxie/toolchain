Closes A11-690

`blankComments` is linear on a long line (100,000 `}/`), on `const x = <a>;` lines in a `.tsx` file and on `/*` with no closer, and an iterative scan reads `${` and `<a>{` 20,000 deep. `localImports` skips a file `blankComments` throws on and warns.

Acceptance:

```bash
npx rstest run src/lib/blank-comments src/lib/local-import-closure
```

**Positive control.** On the base (`blank-comments.ts` from `origin/main`), 5 of the 7 tests of `blank-comments-pathological.test.ts` fail (the two cases that keep behaviour pass there, as they must), and `local-import-closure-skip.test.ts` fails with `localImports` as it was (no catch). The existing `blank-comments.test.ts` (every case, the TypeScript oracle, the 20-million-character template) passes unchanged.
