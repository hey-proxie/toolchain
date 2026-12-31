A test file whose worker SIGINT, SIGTERM or SIGTSTP killed is named in the `VERDICT` line as a file with no result, even when the worker died before
the run acted on its own signal, or only the worker had it (HEY-620, step 1 of 2). `src/verdict-reporter-ended-run.test.ts` drives real `rstest run`s.

Acceptance:

```bash
pnpm run build
pnpm exec rstest run src/verdict-reporter src/rstest-config
pnpm run typecheck
```
