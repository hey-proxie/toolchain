---
"@hey-proxie/toolchain": minor
---

`toolchain check` without `--plan` runs each rstest check once and answers with a `result` document: planned, started, completed and missing files, test counts and a status that is never `pass` when a file has no result. `createVerdictReporter` writes a record of the run where `TOOLCHAIN_RUN_RECORD` names a file; the `VERDICT` line and exit code are unchanged. A `test` script that watches, or runs part of the suite (`--changed`, `--shard`, `-t` and the like), is now refused, and a root that only depends on rstest is no longer a check beside a member's.
