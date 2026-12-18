Refs HEY-190 (step 1 of 5: rename and publish gate)

Acceptance:

```bash
pnpm install --frozen-lockfile
pnpm run build
node -e 'const p=require("./package.json"); if(p.name!=="@hey-proxie/toolchain"||p.bugs.url!=="https://github.com/hey-proxie/toolchain/issues") process.exit(1)'
pnpm exec rstest run src/package.test.ts scripts/release-workflow.test.ts scripts/auto-arm-octo-sts.test.ts scripts/dependabot-config.test.ts
node dist/dependabot-config.mjs --check
pnpm run pack-check
```

**Positive control.** `scripts/release-workflow.test.ts` refuses the pre-gate `release.yml` for the three gate properties and for the no-token property, and each MUTATION case breaks one property of the current file and is refused for that one.
