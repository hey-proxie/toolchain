An rstest 1.x run with passing or failing tests read `VERDICT REFUSED: 0 tests run` (HEY-709), because 1.x renamed `pass`, `fail` and `skip`. The verdict line, the run record and the downstream comparison now read both vocabularies, and a status in neither is red and named. The candidate gate runs the packed package on `@rstest/core@1.0.2`.

Acceptance:

```bash
pnpm run build
pnpm exec rstest run src/verdict-reporter scripts/compatibility
pnpm run typecheck
```
