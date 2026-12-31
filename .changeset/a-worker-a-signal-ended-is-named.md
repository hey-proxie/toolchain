---
"@hey-proxie/toolchain": patch
---

A test file whose worker died of SIGINT, SIGTERM or SIGTSTP is named in the `VERDICT` line as a file with no result (HEY-620). Before, rstest's record of the dead worker read as a failed test or file, and the line named nothing.
