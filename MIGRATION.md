# Migrating from `@a11ign/toolchain` to `@hey-proxie/toolchain`

The package moved with its repository: `a11ign/toolchain` is now `hey-proxie/toolchain`, and it publishes as `@hey-proxie/toolchain` from `0.18.0`. The `exports` are unchanged, so a consumer changes the scope and nothing else in its imports. Everything that named an organisation is now an input, an option or a config value with a neutral default; the second column gives the new name, the third what a11ign adds so that its behaviour is the same as `0.17.4`.

## The steps

All of it goes in one pull request, so that it can be undone in one.

1. Rename, by the table below: the manifest, imports, `tsconfig` `extends`, `npx` calls, every `node_modules/@a11ign/toolchain/...` path in a script, workflow, git hook or test, and the tests that assert the name. Leave records of the past (changelogs, changesets, `.acceptance/`, decision records) as they are. Keep a `pnpm` override that names `@a11ign/toolchain` under another package (`"<package>>@a11ign/toolchain"`) while a published dependency still asks for the old name; the lockfile keeps its copies too.
2. Write `owner` and the `npm.frozen` entries (below) into `.github/dependabot-extra.json`, **before** step 4. The new package freezes nothing by itself.
3. Install with the repository's own package manager and commit the lockfile.
4. Run `dependabot-config --write`. In `.github/dependabot.yml` only the header may change. If it would drop a freeze it writes nothing and prints the entries to add. `dependabot-auto.yml` changes more: a newer version gives its jobs time limits and reads cancelled runs. That comes with the version; do not edit it out. `--write` also drops every hand edit to `dependabot-auto.yml`, so read that diff and put back what the repository added.
5. Run the repository's lint, type check and tests, and `dependabot-config --check`. The new name sorts elsewhere in `package.json`: `eslint --fix` moves it, except where `eslint-suppressions.json` lists that file, so move the line by hand there.

**To undo it**, revert that one pull request and install again: the manifest, lockfile and generated files go back together.

## What changes

| Old | New | Input or value to add |
|---|---|---|
| `"@a11ign/toolchain": "<version>"` in `package.json` | `"@hey-proxie/toolchain": "<the newest release>"` | none. An exact version stays exact. A caret on `0.x` does not reach the next minor: `^0.24.0` stops before `0.25.0` |
| `import ... from "@a11ign/toolchain/<export>"` (every `exports` key) | `import ... from "@hey-proxie/toolchain/<export>"` | none |
| `"extends": "@a11ign/toolchain/tsconfig.base.json"` | `"extends": "@hey-proxie/toolchain/tsconfig.base.json"` | none |
| `npx --yes --package @a11ign/toolchain <bin>` (`layout-check`, `boundary-check`, `js-to-ts`, `dependabot-config`) | `npx --yes --package @hey-proxie/toolchain <bin>` | none |
| `a11ign/toolchain/.github/workflows/release-per-merge.yml@<sha>` | `hey-proxie/toolchain/.github/workflows/release-per-merge.yml@<sha>` | none; the inputs are unchanged. A pin that already names `hey-proxie/toolchain` keeps working and does not move with the package |
| `a11ign/toolchain/.github/workflows/changeset-required.yml@<sha>` | `hey-proxie/toolchain/.github/workflows/changeset-required.yml@<sha>` | none; `releasable-paths` is unchanged |
| a repository's own copy of `auto-arm.yml` | `hey-proxie/toolchain/.github/workflows/auto-arm.yml@<sha>` (callable, new) | optional. Inputs `base-branch`, `hold-label-prefix`, `octo-sts-identity`, `caller-workflow`, `merge-method`; the caller's `.github/chainguard/auto-arm.sts.yaml` binds `job_workflow_ref` to `hey-proxie/toolchain/\.github/workflows/auto-arm\.yml@[0-9a-f]{40}` (see the README) |
| npm trusted publisher of `@a11ign/toolchain` (repository `a11ign/toolchain`) | not needed by a consumer | a consumer keeps its own trusted publisher; only the `uses:` path above changes |
| `.github/dependabot-extra.json` with no `owner`, and the built-in `FROZEN` list | `.github/dependabot-extra.json` with `owner` and `npm.frozen` | `"owner": { "login": "a11ign", "id": "320310787" }`, and `"npm": { "frozen": [...] }` with the four entries below, reasons verbatim |
| header of the generated `.github/dependabot.yml` and `dependabot-auto.yml`: `(@a11ign/toolchain)` and `the template in a11ign/toolchain` | `(@hey-proxie/toolchain)` and `the template in hey-proxie/toolchain` | run `dependabot-config --write` once after the upgrade; the header is what changes |
| `A11IGN_PROJECT_ROOT` (`lib/walk-scope`) | `TOOLCHAIN_PROJECT_ROOT`, with no alias | set the new name wherever the old one was set |
| `A11Y_ALLOW_FOREIGN_RESOLUTION` (`lib/worktree-resolution`) | `TOOLCHAIN_ALLOW_FOREIGN_RESOLUTION`, with no alias | set the new name wherever the old one was set |
| the scope `@a11ign` and the unscoped package `a11ign`, built in to `isolation-gate`, `worktree-resolution` and `walk-scope-discovery` | the `scope` and `names` options | `scope: "@a11ign"` (`suiteStartVerdict`, `worktreeResolution`, `packageIndex`, `declareWalkScope`, `checkIsolation`, `packedRangeProblems`, `internalDependencies`), and `names: ["a11ign"]` for `packageIndex` and `declareWalkScope` only. An unscoped root with no `scope` throws |
| `productHome(root)` reading `packages/cli/package.json` | `productHome(root, { manifest })`, reading `package.json` by default | `productHome(root, { manifest: "packages/cli/package.json" })` |
| `FROZEN` of `@hey-proxie/toolchain/dependabot-frozen` holding four a11ign packages | the export stays and is `[]`: a test that reads it now gets an empty list, and should read `.github/dependabot-extra.json` | the `npm.frozen` entries below |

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
