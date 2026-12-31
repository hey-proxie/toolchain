The host suite lease helper reads rstest's watch options as rstest 0.12.6 does. A run that watches asks for no lease, and a run that tests once asks for one.

Acceptance:

```bash
pnpm exec rstest run scripts/host-suite-lease.test.ts
```
