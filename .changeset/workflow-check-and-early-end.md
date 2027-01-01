---
"@hey-proxie/toolchain": minor
---

New bin and export `workflow-check`: fails on a job with no time limit, on a called workflow whose jobs have none, on a newer push that does not end the older run, and on early ending set up wrong; `--write` adds limits from real job times, and a job that became much slower than a week before is warned about. New actions `actions/end-run` and `actions/run-verdict` end a pull request run at its first failure without letting it read green; a merge-queue run is never ended early. The generated `dependabot-auto.yml` reruns an ended run whole: run `dependabot-config --write` after updating.
