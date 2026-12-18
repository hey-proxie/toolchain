---
"@hey-proxie/toolchain": minor
---

`auto-arm.yml` is callable. Another repository calls it with `workflow_call` and sets only what differs from the defaults: `base-branch` (`main`), `hold-label-prefix` (`hold:`), `octo-sts-identity` (`auto-arm`, the policy file in the caller's `.github/chainguard/`), `caller-workflow` (`auto-arm.yml`, the caller's file that `relay` dispatches) and `merge-method` (`squash`; a run on the file's own triggers keeps `merge`). A run on the file's own triggers reads the same defaults, so a repository that does not call it is unchanged. The sweep's filter now lives in the workflow, so `.github/auto-arm.jq` is gone, and the workflow header documents the policy a caller writes. `release.yml` no longer waits for a repository variable: npm and the trusted publisher are set up, so the first merge after this one publishes 0.18.0 by OIDC. The comments and fixtures of `release-per-merge.yml`, `changeset-required.yml` and `scorecard.yml` name no organisation.
