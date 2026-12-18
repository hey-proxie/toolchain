---
"@hey-proxie/toolchain": minor
---

`dependabot-config` names no organisation. The owner the approval's Octo STS policies must name is `owner: { login, id }` in `.github/dependabot-extra.json`; with no `owner`, it is read from the policies, and both must agree on owner id and repository id. The packages a repository freezes are `<ecosystem>.frozen` entries in the same file, written first as `FROZEN: <reason>`. `FROZEN` (`./dependabot-frozen`) is now empty, and `OWNER_IDS` and `OWNER_ID` are removed from `./dependabot-auto`; `verifyPolicies` and `autoProblems` take `{ owner }`.
