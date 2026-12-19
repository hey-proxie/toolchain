`release.yml` called a `release-per-merge.yml` from before the SBOM (A11-546), so releases carried no `.cdx.json`. The pin now points at `7b8fe58`, which has the `attest` job (with HEY-204's registry wait) and `sbom-check` in `publish` and `tag`. A new test reads the pinned file with `git show` and refuses a pin without them; with the old pin put back, it fails. `checks` in `ci.yml` now takes the full history so the test can read the commit.

Acceptance:

```bash
bash -c 'set -euo pipefail; sha=$(grep -oE "release-per-merge.yml@[0-9a-f]{40}" .github/workflows/release.yml | cut -d@ -f2); git merge-base --is-ancestor 868b156 "$sha"; git merge-base --is-ancestor 34eeaa5 "$sha"; git merge-base --is-ancestor 7b8fe58 "$sha"; git show "$sha:.github/workflows/release-per-merge.yml" | grep -q "release-per-merge.ts registry-tarball"; pnpm build >/dev/null; pnpm exec rstest run scripts/release-workflow.test.ts'
```
