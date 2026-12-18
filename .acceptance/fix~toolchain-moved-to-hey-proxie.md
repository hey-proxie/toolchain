This repository was transferred from `a11ign/toolchain` to `hey-proxie/toolchain` on 2026-12-18 (repository id 1405342348, unchanged; owner id now 365637711). GitHub does not follow a repository redirect for a reusable workflow's `uses:`, so `release.yml`'s call to its own `release-per-merge.yml` by the old name stopped loading (a dependabot pull request's merge-queue run failed with "workflow file issue" at 18:52Z). The OIDC `sub` carries the owner's immutable id, so the three Octo STS policies (`auto-arm`, `dependabot-approve`, `dependabot-guard`) named `repo:a11ign@320310787/toolchain@...` and `a11ign/toolchain/...` job workflow refs, and could not mint for this repository any more.

This repoints the call (same pinned SHA) and the three policies to `hey-proxie@365637711` and `hey-proxie/toolchain/...`, and the tests that pin the policies follow. Put the a11ign subject back in `auto-arm.sts.yaml` and `auto-arm-octo-sts.test.ts` fails. The rest of the de-a11ign work (package name, inputs, docs) is HEY-190.

Acceptance:

```bash
bash -c 'set -euo pipefail; pnpm build >/dev/null; pnpm exec rstest run scripts/auto-arm-octo-sts.test.ts scripts/dependabot-config.test.ts scripts/release-workflow.test.ts'
bash -c 'set -euo pipefail; ! grep -rnE "uses: *a11ign/toolchain/" .github/workflows'
bash -c 'set -euo pipefail; for f in auto-arm dependabot-approve dependabot-guard; do grep -qE "^subject(_pattern)?: repo:hey-proxie@365637711/toolchain@1405342348:ref:refs/heads/main$" .github/chainguard/$f.sts.yaml || { echo "$f: subject"; exit 1; }; done'
```
