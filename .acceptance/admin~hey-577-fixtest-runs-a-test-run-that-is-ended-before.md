A test run that a signal ends, or with a test file that has no result, printed `VERDICT pass` (HEY-577). It now prints `VERDICT fail`, names the files and never exits 0. This is step 1 of 2: the toolchain's verdict. `src/verdict-reporter-ended-run.test.ts` drives real `rstest run`s, ended by SIGTERM and SIGKILL.

Acceptance:

```bash
pnpm run build
pnpm exec rstest run src/verdict-reporter src/rstest-config
pnpm run typecheck
```
