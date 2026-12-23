Closes HEY-278

Every job of this repository's workflows has a time limit, the reusable ones and the generated `dependabot-auto.yml` included, and a test fails when a job has none.

Acceptance:

```bash
pnpm run build
pnpm exec rstest run src/workflow-job-limits src/dependabot-auto scripts/dependabot-config
pnpm run lint
pnpm run typecheck
```
