---
"@hey-proxie/toolchain": minor
---

Every job of the generated `.github/workflows/dependabot-auto.yml` has `timeout-minutes: 5` (HEY-278). Without one, GitHub lets a job that hangs run for 6 hours. The template changed, so a consumer's `dependabot-config --check` goes red on this release until `dependabot-config --write` is run there. The jobs of the reusable `changeset-required.yml` and `auto-arm.yml`, and `version`, `publish` and `tag` of `release-per-merge.yml`, are limited to 5 minutes too; a caller gets those when it moves the commit it pins.
