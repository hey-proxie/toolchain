Step 1 of 2 of HEY-682. `pnpm run consumer-check` now packs this tree from a copy with no `dist` and runs two gates on the tarball, each in new folders
outside the repository: the README's quick start, and a candidate gate over every export, declaration, bin, expected file and expected failure, which
is also seen to be red on two broken tarballs. `scripts/clean-consumer.ts @hey-proxie/toolchain@<version>` smoke-tests a published version, and
`published-smoke.yml` runs that weekly. The README's quick start is corrected where running it failed. What was run is in `docs/verification/HEY-682.md`.

Acceptance:

```bash
pnpm run build
pnpm exec rstest run scripts/compatibility scripts/no-org-assumptions src/workflow-job-limits
pnpm run consumer-check
pnpm run typecheck
pnpm run lint
```
