Step 2 of 2 of HEY-682. `pnpm run consumer-check` now also installs the packed candidate in six fixture repositories and runs each one's steps.
`scripts/compatibility/downstream.ts` is the opt-in run that compares each real consumer, at its pinned commit, as it is today and with the candidate,
in two clean copies. Its first report is `docs/consumers/compatibility.md`.

Acceptance:

```bash
pnpm run build
pnpm exec rstest run scripts/compatibility scripts/no-org-assumptions
pnpm run consumer-check
pnpm run typecheck
pnpm run lint
```
