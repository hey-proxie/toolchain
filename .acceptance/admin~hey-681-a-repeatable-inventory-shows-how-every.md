`scripts/consumer-inventory.ts` writes a deterministic inventory of which repositories use the toolchain, which parts and at which version, live or offline
(HEY-681). The first real result is in `docs/consumers/`, and what was proven and what was not in `docs/verification/HEY-681.md`. Nothing published changes.

Acceptance:

```bash
pnpm run build
pnpm exec rstest run scripts/consumer-inventory scripts/no-org-assumptions
pnpm run typecheck
pnpm run lint
```
