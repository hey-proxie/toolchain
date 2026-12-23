Refs HEY-298

This repository's own suite takes one of the host's suite slots where atomaut is installed, so its runs and atomaut's share one lock and one limit. With `CI` set or no atomaut it runs as before. The published package does not change.

Acceptance:

```bash
pnpm run build
pnpm exec rstest run scripts/host-suite-slot
pnpm run lint
pnpm run typecheck
```
