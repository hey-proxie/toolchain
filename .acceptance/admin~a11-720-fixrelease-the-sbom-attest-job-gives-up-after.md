The `attest` job of `release-per-merge.yml` gave up on the registry after ten `npm pack` tries 15 s apart (about 150 s), but the registry lists a version 121 to 305 s after `publish` ends, and npm's cache kept answering "not found" after that. Every npm release on the old pin was published with no SBOM attestation (A11-720).

A new `registry-tarball <name> <version> <dest-dir>` command in `scripts/release-per-merge.ts` asks the registry's version document with `no-store` and `cache-control: no-cache`, downloads `dist.tarball`, checks it against `dist.integrity`, retries a 404, a 5xx and a network error with a pause that doubles from 15 s to 60 s up to a 15-minute deadline, fails at once on any other status, and logs every try. The `attest` job runs it (with the `.release-tool` checkout `publish` uses) and has `timeout-minutes: 20`. Put the `seq 1 10` loop back and the attest-job test fails; make the wait stop at 150 s and the 305 s test fails.

Acceptance:

```bash
bash -c 'set -euo pipefail; pnpm build >/dev/null; pnpm exec rstest run scripts/release-per-merge.test.ts'
bash -c 'set -euo pipefail; ! grep -n "npm pack" .github/workflows/release-per-merge.yml; grep -n "registry-tarball" .github/workflows/release-per-merge.yml'
```
