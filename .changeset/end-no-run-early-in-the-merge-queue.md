---
"@hey-proxie/toolchain": patch
---

No run is ended early in the merge queue: `actions/end-run` does nothing on `merge_group`, and `workflow-check` asks every `end-<job>` for an `if` that starts with `github.event_name == 'pull_request' &&`, and asks no `end-` job of a workflow only the merge queue starts (HEY-680).
