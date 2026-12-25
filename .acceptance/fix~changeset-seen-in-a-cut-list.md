GitHub lists at most 3,000 files of a pull request. The changeset check refused every longer pull request, one that adds a changeset included, though its message asks for one. A changeset it can see, or a `no-release:` line, now answers. A cut list that shows neither is still refused.

Acceptance:

```bash
pnpm exec rstest run scripts/changeset-required.test.ts
```
