# HEY-190 step 2 of 5: Dependabot without an org

`dependabot-config` takes the policy owner and the frozen packages from `.github/dependabot-extra.json` (`owner`, `<ecosystem>.frozen`) instead of a11ign constants.

Acceptance:
```bash
pnpm run build
node dist/dependabot-config.mjs --check
pnpm exec rstest run src/dependabot-config.test.ts src/dependabot-auto.test.ts scripts/dependabot-config.test.ts
```
