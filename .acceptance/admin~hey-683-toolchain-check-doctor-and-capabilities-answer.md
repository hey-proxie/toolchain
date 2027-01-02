Step 2 of 2 of HEY-683. `toolchain check` runs each rstest check once and answers with one `result` document, read from a record the verdict
reporter writes, never from printed text.

Acceptance:

```bash
pnpm run build
pnpm exec rstest run src/toolchain-cli src/verification src/verdict-reporter src/rstest-config module-boundaries no-org-assumptions
pnpm run consumer-check
pnpm run typecheck
pnpm run lint
```
