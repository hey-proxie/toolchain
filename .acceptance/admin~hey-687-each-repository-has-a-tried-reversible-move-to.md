`dependabot-config --write` no longer drops a freeze: when the committed `dependabot.yml` ignores a package under `# FROZEN:` and the new file would not, it writes nothing and exits 2. `MIGRATION.md` gives the move to `@hey-proxie/toolchain` as steps, with the undo (HEY-687).

Acceptance:

```bash
pnpm run build
pnpm exec rstest run src/dependabot-config.test
pnpm run typecheck
pnpm run lint
```
