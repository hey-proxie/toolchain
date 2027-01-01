Trial T9 of HEY-680 (never to be merged): one test that fails only when `GITHUB_EVENT_NAME` is `merge_group`.

Acceptance:

```bash
pnpm run build
env -u GITHUB_EVENT_NAME pnpm exec rstest run src/trial-t9-merge-queue
```
