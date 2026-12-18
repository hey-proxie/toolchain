---
"@hey-proxie/toolchain": patch
---

The README is written for any repository: what you get, a five-minute quick start (install, the TypeScript base, the rstest config, the release and auto-arm workflows) and every workflow input, config key, option and environment variable in a table. `MIGRATION.md` is new and ships in the package: one table from the `@a11ign/toolchain` import, workflow path, environment variable and option to its new name and the value a11ign adds. Two tests keep it so: no tracked file outside the history records names the organisation, and every `workflow_call` input is in the README. `pack-check` now also refuses a tarball without a document `files` lists.
