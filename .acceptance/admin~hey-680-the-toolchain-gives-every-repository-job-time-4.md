No run is ended early in the merge queue (HEY-680, step 3 of 5): every `end-` job runs on a pull request only, `workflow-check` asks for that, and `actions/end-run` does nothing on `merge_group`.

Acceptance:

```bash
pnpm run build
pnpm exec rstest run src/workflow-adoption src/workflow-job-limits src/workflow-check
node dist/workflow-check.mjs
pnpm run typecheck
```
