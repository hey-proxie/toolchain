---
"@hey-proxie/toolchain": patch
---

The `VERDICT` line and the run record `toolchain check` reads now read rstest 1.x, which renamed the result statuses: a 1.x run with passing or failing tests read `VERDICT REFUSED: 0 tests run`. A result with a status the reporter does not know is now red: the line says `VERDICT fail:` and names it, the run exits 1 where it would exit 0, and the record has `assertionFailed`.
