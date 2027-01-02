---
"@hey-proxie/toolchain": minor
---

`toolchain check --changed` can choose the tests a change needs, asking the repository's own rstest. It starts in shadow mode: everything runs, and the document says what would have been chosen and which failed files that misses. `toolchain.config.json` takes `{"selection": {"mode": "shadow" | "on", "always": [globs], "ignore": [globs]}}`. Whatever is not accounted for runs everything. Replaces the fallback reason `selection-not-available`.
