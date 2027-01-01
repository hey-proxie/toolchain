`blankComments` is checked against TypeScript on generated and damaged modules, a quadratic shape (a `/` that never closes as a regex literal) is fixed, a lone CR line end is read as one, and a test holds which parts of `src/` may import which (HEY-686).

Acceptance:

```bash
pnpm run build
pnpm exec rstest run src/lib/blank-comments src/lib/local-import-closure scripts/module-boundaries src/verification/contract
pnpm run typecheck
```
