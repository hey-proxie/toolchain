---
"@hey-proxie/toolchain": minor
---

`defineToolchainConfig` now sets `testTimeout` and `hookTimeout` to 5 minutes (300 000 ms) each, where both were `0` (no limit) and a test awaiting a promise nobody settles held its `rstest run` for days (HEY-147, HEY-234). A test or hook that runs past 5 minutes now fails, and the run names it. The way back is two new options: `defineToolchainConfig({ root, include, testTimeout, hookTimeout })`, in milliseconds, where `0` still means no limit; a negative, `NaN` or infinite value throws a `RangeError`. A single test can also pass `{ timeout }`. A repository that already overrides both values after spreading the config (agent-org) is unaffected.
