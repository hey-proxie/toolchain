---
"@hey-proxie/toolchain": patch
---

`@hey-proxie/toolchain/rstest-config` re-exports the type `RstestConfig`, so a pnpm consumer that type-checks an `rstest.config.ts` exporting `defineToolchainConfig(…)` under the shared base no longer stops with TS2883 (HEY-710).
