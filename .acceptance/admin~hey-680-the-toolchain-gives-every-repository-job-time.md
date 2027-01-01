`workflow-check` fails on a job with no time limit, a called workflow whose jobs have none, a newer push that does not end the older run, and early
ending set up wrong, and warns of a job that became much slower. `actions/end-run` ends a pull request or merge-queue run at its first failure, and
`actions/run-verdict` keeps an ended run from reading green (HEY-680, step 1 of 5).

Acceptance:

```bash
pnpm run build
pnpm exec rstest run src/workflow-check src/workflow-job-limits src/dependabot-auto src/layout-check src/entries src/package scripts/early-end-minutes
pnpm run typecheck
```
