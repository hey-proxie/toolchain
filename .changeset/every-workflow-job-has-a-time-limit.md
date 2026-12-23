---
"@hey-proxie/toolchain": minor
---

Every job of the generated `.github/workflows/dependabot-auto.yml` has `timeout-minutes: 5` (HEY-278). Without one, GitHub lets a job that hangs run for 6 hours. A `ci` run that a job's time limit cut ends `cancelled`, so its `red` job said nothing on the Dependabot pull request: it now comments when `gate` failed in a cancelled run, and still leaves alone a run that a newer one superseded. The template changed, so a consumer's `dependabot-config --check` goes red on this release until `dependabot-config --write` is run there. The jobs of the reusable `changeset-required.yml` and `auto-arm.yml`, and `version`, `publish` and `tag` of `release-per-merge.yml`, are limited to 5 minutes too; a caller gets those when it moves the commit it pins.
