A consumer's `rstest.config.ts` that exports `defineToolchainConfig(…)` type-checks under the shared base: `rstest-config` re-exports
`RstestConfig`, and the README's quick start now includes the config in the type check.

Acceptance:

```bash
pnpm run build
pnpm exec rstest run scripts/rstest-config-declaration
pnpm run consumer-check
pnpm run typecheck
pnpm run lint
```
