# HEY-190 step 4 of 5: workflows

`auto-arm.yml` is callable (`workflow_call`, five inputs with neutral defaults), the release workflows' comments and fixtures name no organisation, and `release.yml` publishes on merge now that npm is set up.

Acceptance:
```bash
pnpm exec rstest run scripts/auto-arm-octo-sts.test.ts scripts/auto-arm-filter.test.ts scripts/release-workflow.test.ts scripts/release-per-merge.test.ts scripts/changeset-required.test.ts scripts/release-parity.test.ts
pnpm run typecheck
pnpm run lint
node dist/dependabot-config.mjs --check
```
