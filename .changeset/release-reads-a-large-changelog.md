---
"@hey-proxie/toolchain": patch
---

`release-per-merge` reads a released CHANGELOG over 1 MiB. `git show <tag>:CHANGELOG.md` ran with `execFileSync`'s default 1 MiB buffer, so a package whose CHANGELOG passed it (hey-proxie/atomaut at v0.382.0, 1,048,849 bytes) failed its `version` job with `spawnSync git ENOBUFS` and released nothing. Every git call the script makes now has a 256 MiB buffer (`GIT_OUTPUT_LIMIT`).
