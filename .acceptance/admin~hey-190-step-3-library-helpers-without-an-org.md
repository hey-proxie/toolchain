# HEY-190 step 3 of 5: library helpers without an org

`isolation-gate`, `worktree-resolution`, `walk-scope-discovery` and `product-home` take the repository's scope and manifest as options, defaulting to what the repository itself says. Fixtures use `@example-org`.

Acceptance:
```bash
pnpm run build
pnpm exec rstest run src/lib src/lib-tier-1.test.ts src/lib-tier-2.test.ts src/lib-tier-3.test.ts src/entries.test.ts src/layout-check.test.ts src/boundary-check.test.ts src/refusal-owners-are-open.test.ts
pnpm run typecheck
pnpm run lint
```
