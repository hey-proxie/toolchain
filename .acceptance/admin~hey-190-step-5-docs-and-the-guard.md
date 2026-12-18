# HEY-190 step 5 of 5: docs and the guard

The README is rewritten for any repository, `MIGRATION.md` maps `@a11ign/toolchain` to `@hey-proxie/toolchain`, and two tests keep both true: no tracked file outside the history records names the organisation, and every workflow input is in the README.

Acceptance:
```bash
pnpm exec rstest run scripts/no-org-assumptions.test.ts scripts/readme-documents-inputs.test.ts scripts/release-pack-contents.test.ts scripts/npx-one-liner.test.ts
pnpm run typecheck
pnpm run lint
pnpm run pack-check
node dist/dependabot-config.mjs --check
```
