This repository adopts its own workflow check and early ending (HEY-680, step 3 of 5): `ci` runs `workflow-check` in `checks`, each job but `gate` has
an `end-<job>` that alone holds `actions: write` and ends a failed run, `gate` begins with `run-verdict`, and `release.yml` is pinned at a release whose jobs all have time limits.

Acceptance:

```bash
pnpm run build
pnpm exec rstest run src/workflow-adoption src/workflow-job-limits src/workflow-check scripts/changeset-required scripts/release-workflow scripts/auto-arm
node dist/workflow-check.mjs
pnpm run typecheck
```
