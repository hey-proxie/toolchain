---
"@hey-proxie/toolchain": minor
---

A run is ended at its first failure by a job of its own, `end-<job>`, which alone holds `actions: write`: no job that installs or runs code holds it. `workflow-check` asks for that shape and refuses a job with `actions: write` that has a checkout, an install or a `run` of repository code. `actions/end-run` is that job's one step: `failed-job` is required, and `limit-minutes` is gone (HEY-680).
