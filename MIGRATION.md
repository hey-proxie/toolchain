# Migrating from `@a11ign/toolchain` to `@hey-proxie/toolchain`

The package moved with its repository: `a11ign/toolchain` is now `hey-proxie/toolchain`, and it publishes as `@hey-proxie/toolchain` from `0.18.0`. The `exports` are unchanged, so a consumer changes the scope and nothing else in its imports. Everything that named an organisation is now an input, an option or a config value with a neutral default; the second column gives the new name, the third what a11ign adds so that its behaviour is the same as `0.17.4`.

| Old | New | Input or value to add |
|---|---|---|
| `"@a11ign/toolchain": "<version>"` in `package.json` | `"@hey-proxie/toolchain": "^0.18.0"` | none |
| `import ... from "@a11ign/toolchain/<export>"` (every `exports` key) | `import ... from "@hey-proxie/toolchain/<export>"` | none |
| `"extends": "@a11ign/toolchain/tsconfig.base.json"` | `"extends": "@hey-proxie/toolchain/tsconfig.base.json"` | none |
| `npx --yes --package @a11ign/toolchain <bin>` (`layout-check`, `boundary-check`, `js-to-ts`, `dependabot-config`) | `npx --yes --package @hey-proxie/toolchain <bin>` | none |
| `a11ign/toolchain/.github/workflows/release-per-merge.yml@<sha>` | `hey-proxie/toolchain/.github/workflows/release-per-merge.yml@<sha>` | none; the inputs are unchanged. Re-pin to a sha of `0.18.0` or later |
| `a11ign/toolchain/.github/workflows/changeset-required.yml@<sha>` | `hey-proxie/toolchain/.github/workflows/changeset-required.yml@<sha>` | none; `releasable-paths` is unchanged |
| a repository's own copy of `auto-arm.yml` | `hey-proxie/toolchain/.github/workflows/auto-arm.yml@<sha>` (callable, new) | optional. Inputs `base-branch`, `hold-label-prefix`, `octo-sts-identity`, `caller-workflow`, `merge-method`; the caller's `.github/chainguard/auto-arm.sts.yaml` binds `job_workflow_ref` to `hey-proxie/toolchain/\.github/workflows/auto-arm\.yml@[0-9a-f]{40}` (see the README) |
| npm trusted publisher of `@a11ign/toolchain` (repository `a11ign/toolchain`) | not needed by a consumer | a consumer keeps its own trusted publisher; only the `uses:` path above changes |
| `.github/dependabot-extra.json` with no `owner`, and the built-in `FROZEN` list | `.github/dependabot-extra.json` with `owner` and `npm.frozen` | `"owner": { "login": "a11ign", "id": "320310787" }`, and `"npm": { "frozen": [...] }` with the four entries below, reasons verbatim |
| header of the generated `.github/dependabot.yml` and `dependabot-auto.yml`: `(@a11ign/toolchain)` and `the template in a11ign/toolchain` | `(@hey-proxie/toolchain)` and `the template in hey-proxie/toolchain` | run `dependabot-config --write` once after the upgrade; the header is what changes |
| `A11IGN_PROJECT_ROOT` (`lib/walk-scope`) | `TOOLCHAIN_PROJECT_ROOT`, with no alias | set the new name wherever the old one was set |
| `A11Y_ALLOW_FOREIGN_RESOLUTION` (`lib/worktree-resolution`) | `TOOLCHAIN_ALLOW_FOREIGN_RESOLUTION`, with no alias | set the new name wherever the old one was set |
| the scope `@a11ign` and the unscoped package `a11ign`, built in to `isolation-gate`, `worktree-resolution` and `walk-scope-discovery` | the `scope` and `names` options | `scope: "@a11ign"` and `names: ["a11ign"]` (`packageIndex`, `declareWalkScope`, `checkIsolation`, `packedRangeProblems`, `internalDependencies`) |
| `productHome(root)` reading `packages/cli/package.json` | `productHome(root, { manifest })`, reading `package.json` by default | `productHome(root, { manifest: "packages/cli/package.json" })` |
| `FROZEN` of `@hey-proxie/toolchain/dependabot-frozen` holding four a11ign packages | the export stays and is `[]` | the `npm.frozen` entries below |

The four `npm.frozen` entries `0.17.4` carried, which a11ign writes into its `.github/dependabot-extra.json` so that its generated `ignore` list is the same:

```json
{
  "owner": { "login": "a11ign", "id": "320310787" },
  "npm": {
    "frozen": [
      { "name": "@a11ign/screenreader-worker", "reason": "in the fleet's pins manifest (control deploy-pins.json `layers`, A11-205): the fleet runs the release it pins" },
      { "name": "@a11ign/screenreader-fleet", "reason": "in the fleet's pins manifest (control deploy-pins.json `layers`, A11-205): the fleet runs the release it pins" },
      { "name": "@guidepup/guidepup", "reason": "its version picks the NVDA version CI evidence runs on (a11ign/a11ign ADR 0033): a move needs a recapture and a fleet-wide change" },
      { "name": "@guidepup/setup", "reason": "its version picks the NVDA version CI evidence runs on (a11ign/a11ign ADR 0033): a move needs a recapture and a fleet-wide change" }
    ]
  }
}
```

Consumers switch after the first `@hey-proxie/toolchain` publish, and `0.17.4` is the last `@a11ign/toolchain`.
