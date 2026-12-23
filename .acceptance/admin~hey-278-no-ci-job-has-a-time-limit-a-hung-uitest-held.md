Closes HEY-278

Every job defined in this repository's workflows has a time limit, the reusable ones and the generated `dependabot-auto.yml` included, and a test fails when a job has none. The `red` job of `dependabot-auto.yml` now also comments on a run that a time limit cut. `release.yml` calls `release-per-merge.yml` at a pinned commit, so its own releases get the new limits when that pin moves.

Acceptance:

```bash
pnpm run build
pnpm exec rstest run src/workflow-job-limits src/dependabot-auto scripts/dependabot-config
pnpm run lint
pnpm run typecheck
```
