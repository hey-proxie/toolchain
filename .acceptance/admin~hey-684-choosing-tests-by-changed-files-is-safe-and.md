# HEY-684: choosing tests by changed files

`toolchain check --changed` asks the repository's own rstest which tests each changed file reaches, and runs everything where a changed file is not
accounted for. It starts in shadow mode: everything runs and the document says what would have been chosen and what that misses.

Acceptance:

```bash
pnpm run build
pnpm exec rstest run src/verification src/toolchain-cli module-boundaries
pnpm run typecheck
pnpm run lint
```
