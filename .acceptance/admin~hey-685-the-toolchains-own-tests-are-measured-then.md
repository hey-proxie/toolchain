HEY-685. This repository's suite no longer waits on fixed timers, and CI's `checks` job builds once. The release gate's broken copies are all still run, with a
stand-in `sleep`; one test runs the real one. Nothing under the published code changes.

Acceptance:

```bash
pnpm run build
pnpm exec rstest run scripts/release-parity scripts/ci-build-once src/verdict-reporter-ended-run src/rstest-config-timeout
pnpm exec tsc --noEmit
pnpm run lint
```
