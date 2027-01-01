This repository adopts its own workflow check and early ending (HEY-680, step 3 of 5): `ci` runs `workflow-check` in `checks`, every job but `gate`
ends a failed run, `gate` begins with `run-verdict`, and `release.yml` is pinned at a release whose jobs all have time limits.

Acceptance:

```bash
pnpm run build
pnpm exec rstest run src/workflow-adoption src/workflow-job-limits scripts/changeset-required scripts/release-workflow scripts/auto-arm
node dist/workflow-check.mjs
pnpm run typecheck
```
