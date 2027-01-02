Step 1 of 2 of HEY-683. The new `toolchain` bin answers `capabilities`, `doctor` and `check --plan` with one versioned JSON document
(`schemas/verification.v1.json`), without running the repository's code unless `--trust-config` says so. Step 2 is running a check and recording it.

Acceptance:

```bash
pnpm run build
pnpm exec rstest run src/toolchain-cli src/verification src/package.test src/entries.test src/layout-check no-org-assumptions
pnpm run consumer-check
pnpm run typecheck
pnpm run lint
```
