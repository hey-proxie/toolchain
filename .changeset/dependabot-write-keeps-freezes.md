---
"@hey-proxie/toolchain": minor
---

`dependabot-config --write` refuses to drop a freeze. When the committed `.github/dependabot.yml` ignores a package under `# FROZEN:` and the new file would not, it writes nothing, exits 2 and prints the `frozen` entries to add to `.github/dependabot-extra.json`. `MIGRATION.md` is now a list of steps to follow from top to bottom, with how to undo the move.
