This repository's own suite now starts again under `atomaut budget run --suite` where the host has atomaut, instead of loading a file from inside the installed tool that had moved (HEY-578). A refusal is red, and a host without atomaut runs the suite as before. On a host with atomaut the output shows no skipped test, with one exception the plan sets: when the installed command says the host is short of memory, the real-start test is skipped and says so. On a host without atomaut, the three tests of the installed command are skipped.

Acceptance:

```bash
pnpm run build
pnpm exec rstest run scripts/host-suite-lease.test.ts
pnpm run typecheck
```
