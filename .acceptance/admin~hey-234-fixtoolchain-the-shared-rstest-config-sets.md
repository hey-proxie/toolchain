Refs HEY-234

`defineToolchainConfig` now defaults `testTimeout` and `hookTimeout` to 300 000 ms (they were `0`, no limit), and takes both as options; `0` stays allowed, and a negative, `NaN`, infinite or non-number value throws a `RangeError`.

Acceptance:

```bash
pnpm install --frozen-lockfile
pnpm run build
pnpm exec rstest run src/rstest-config.test.ts src/rstest-config-timeout.test.ts
pnpm run typecheck
```
