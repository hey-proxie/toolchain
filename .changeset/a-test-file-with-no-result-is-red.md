---
"@hey-proxie/toolchain": minor
---

A run that a signal ended, or with a test file that has no result, prints `VERDICT fail` naming those files and never exits 0 (HEY-577). Before, such a run printed `VERDICT pass`. `defineToolchainConfig` now returns `plugins`: give each of a config's `projects` `plugins: shared.plugins`. CI and non-agent runs now print the line, only for such a run.
