On a host with atomaut, every one-shot `rstest` run of this repository's suite asks for a lease, with or without the word `run` (HEY-599). Watching, listing, `merge-reports`, `init` and up to four named test files ask for none, and neither does a program that is not rstest. On a host without atomaut, the three tests of the installed command are skipped.

Acceptance:

```bash
pnpm run build
pnpm exec rstest run scripts/host-suite-lease.test.ts
pnpm run typecheck
```
