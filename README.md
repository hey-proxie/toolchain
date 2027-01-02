# `@hey-proxie/toolchain`

A ready-made test, build and release toolchain for TypeScript repositories. Install one package and your repository gets the same setup everywhere: a test config, build presets, a TypeScript base, a release on every merge, auto-merge arming, a generated Dependabot configuration and a few ratchets that keep a repository tidy. It is a package and not a template, so a fix reaches every repository by a version bump and five copies cannot drift.

## What you get

| You get | From |
|---|---|
| The rstest config as a function of what differs per repository, the run record and the `VERDICT pass\|fail\|REFUSED` line, red for a test file with no result | `@hey-proxie/toolchain/rstest-config`, `/verdict-reporter` |
| A `node:test` shim, so an existing suite runs on rstest unedited | `/node-test-shim`, `/register-node-test-alias` |
| Rslib presets: one entry per `exports` key, no `dist` emptying, `new URL(..., import.meta.url)` left as written | `/rslib-presets` |
| A strict NodeNext TypeScript base | `@hey-proxie/toolchain/tsconfig.base.json` |
| The one generated `.github/dependabot.yml`, and the workflow that approves and queues patch, minor and Actions updates | the `dependabot-config` bin, `/dependabot-config` |
| A `.js`/`.mjs`/`.cjs` count that only goes down | `/mjs-ratchet` |
| A layout check (single package at the root, a monorepo only for several published packages) | the `layout-check` bin, `/layout-check` |
| A workflow check (a time limit on every job, a newer push that ends the older run, early ending set up right) and a warning for a job that became slower | the `workflow-check` bin, `/workflow-check` |
| A pull request run that ends at its first failure, with a `gate` that says why | the actions `end-run` and `run-verdict` |
| One JSON document saying what a repository can verify, whether the tools are there and what a run would do | the `toolchain` bin, `/verification`, `schemas/verification.v1.json` |
| A list of what a repository reaches into another repository for | the `boundary-check` bin, `/boundary-check` |
| A JSDoc-to-TypeScript conversion that reports only the residue | the `js-to-ts` bin, `/js-to-ts` |
| Helpers: git sandboxes, changed-file and changed-package lookups, an import-closure walk, an isolation gate and more | `/lib/<name>` |
| A release on every merge, with npm trusted publishing, provenance and an attested SBOM | the reusable workflow `release-per-merge.yml` |
| A pull request that touches releasable paths must carry a changeset or a `no-release:` line | the reusable workflow `changeset-required.yml` |
| Auto-merge armed on every approved pull request, minted by Octo STS and never a stored token | the reusable workflow `auto-arm.yml` |

## Quick start (five minutes)

The examples use pnpm. Replace `OWNER` and `REPO` with yours.

**1. Install**, in a repository with a `package.json` that is an ES module.

```sh
pnpm add -D @hey-proxie/toolchain @rstest/core@^0.12.3 typescript@^7 @types/node
pnpm pkg set type=module
```

Keep `@rstest/core` in the range above: a newer one is outside the peer range, and its runs are not read correctly. `@rslib/core` (`^1.0.3`) is a peer for a repository that builds, and `@rstest/coverage-v8` an optional peer for `merge-child-coverage`.

**2. Extend the TypeScript base.**

```json
// tsconfig.json
{ "extends": "@hey-proxie/toolchain/tsconfig.base.json", "include": ["src/**/*.ts", "rstest.config.ts"] }
```

`strict`, NodeNext, `declaration`; `declarationMap` and `sourceMap` off; no `composite`, `outDir` or `rootDir`.

**3. Configure the tests.**

```ts
// rstest.config.ts
import { defineToolchainConfig } from "@hey-proxie/toolchain/rstest-config";

export default defineToolchainConfig({
  root: import.meta.dirname,
  include: ["src/**/*.test.ts"],
});
```

**4. Write a first test, then run it and the type check.**

```ts
// src/first.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";

test("the first test", () => {
  assert.equal(1 + 1, 2);
});
```

```sh
pnpm exec rstest run
pnpm exec tsc --noEmit
```

**5. Release on every merge.** Add `.github/workflows/release.yml`. The file name is what npm's trusted publisher names, so keep it.

```yaml
name: release
on: { push: { branches: [main] } }
jobs:
  release:
    permissions: { contents: write, checks: read, id-token: write, attestations: write }
    concurrency: { group: release, cancel-in-progress: false }
    uses: hey-proxie/toolchain/.github/workflows/release-per-merge.yml@<full sha of a release>
    with: { kind: npm, gate-check: gate }
```

Then, once, on npmjs.com: create the package's trusted publisher (GitHub, repository `OWNER/REPO`, workflow `release.yml`, environment `npm-publish`), and on GitHub create the `npm-publish` environment restricted to `main`. Nothing is published by hand or with a token: the publish job authenticates with the run's OIDC token. A repository whose CI has a job named `gate` is released only when `gate` succeeded on that exact sha. Add a changeset (`pnpm exec changeset`) to each pull request that ships; the push to `main` that carries it versions, publishes, tags and releases it, and `main` is never written.

**6. Arm auto-merge.** Add `.github/workflows/auto-arm.yml`:

```yaml
name: auto-arm
# workflow-check: keeps older runs: the called workflow's own jobs hold their concurrency
on:
  pull_request: { branches: [main], types: [opened, ready_for_review, reopened, synchronize, edited, unlabeled] }
  push: { branches: [main] }
  pull_request_review: { types: [submitted] }
  workflow_dispatch: { inputs: { pr: { required: false, type: string } } }
jobs:
  auto-arm:
    permissions: { contents: read, id-token: write, actions: write }
    uses: hey-proxie/toolchain/.github/workflows/auto-arm.yml@<full sha of a release>
```

and `.github/chainguard/auto-arm.sts.yaml`, the [Octo STS](https://github.com/octo-sts/app) policy that lets it mint (the Octo STS App must be installed on the repository; the ids come from `gh api repos/OWNER/REPO --jq '{id, owner: .owner.id}'`):

```yaml
issuer: https://token.actions.githubusercontent.com
subject_pattern: repo:OWNER@<owner id>/REPO@<repository id>:ref:refs/heads/main
claim_pattern:
  job_workflow_ref: hey-proxie/toolchain/\.github/workflows/auto-arm\.yml@[0-9a-f]{40}
  event_name: push|workflow_dispatch
permissions: { pull_requests: write, contents: write, workflows: write }
```

A called run's OIDC token names the called file, at the full sha the caller pinned, and the caller's repository in `sub`. A pull request holding a label that starts with `hold:` is never armed.

## Workflow inputs

Every input has a neutral default; set only what differs.

### `release-per-merge.yml`

| Input | Required | Default | What it does |
|---|---|---|---|
| `kind` | yes | | `npm` publishes the released packages; `tag` cuts tags and GitHub Releases only |
| `gate-check` | no | `gate` | the check that must have succeeded on the pushed sha |
| `node-version` | no | `22` | Node for every job |
| `pnpm-version` | no | empty | pnpm for a repository whose `package.json` has no `packageManager` |
| `changesets-version` | no | `3.0.3` | the `@changesets/cli` `pnpm dlx` runs, for a repository with no lockfile |
| `lone-package-dir` | no | empty | the directory of the one versioned package when it is not at the root; it is tagged `vx.y.z` |
| `dist-tag` | no | `latest` | the npm dist-tag the packages publish under |
| `release-files` | no | empty | an artifact uploaded earlier in the run, whose `assets/` are attached to the Release |
| `after-version` | no | empty | a shell command run after `changeset version`, before the release commit |
| `python-requirements` | no | empty | a requirements file in a released package's directory, whose pins get their own SBOM |

### `changeset-required.yml`

| Input | Required | Default | What it does |
|---|---|---|---|
| `releasable-paths` | yes | | the paths whose changes ship, as one space-separated string (`src/ packages/cli/`); a pull request changing a non-test file under one needs a changeset or a `no-release:` line |

### `auto-arm.yml`

| Input | Default | What it does |
|---|---|---|
| `base-branch` | `main` | the branch whose pull requests are armed |
| `hold-label-prefix` | `hold:` | a label that starts with this holds a pull request |
| `octo-sts-identity` | `auto-arm` | the policy file name without `.sts.yaml`, in the caller's `.github/chainguard/` |
| `caller-workflow` | `auto-arm.yml` | the caller's file that `relay` dispatches for `arm-approved` |
| `merge-method` | `squash` | `merge`, `squash` or `rebase`: the flag `gh pr merge --auto` is given |

## Configuration

### `defineToolchainConfig`

| Option | Required | What it does |
|---|---|---|
| `root` | yes | the repository root, where run records are kept and `include` resolves |
| `include` | yes | the test files, as globs |
| `preloads` | no | extra `--import` paths for every worker, after the package's own hook; each is a path, never a bare specifier |
| `forceRerunTriggers` | no | files that widen a `rstest run --changed` to the whole suite |
| `testTimeout` | no | the most one test may run, in milliseconds. Default 5 minutes; `0` means no limit. A negative, `NaN` or infinite value throws a `RangeError` |
| `hookTimeout` | no | the same for one hook. Default 5 minutes; `0` means no limit |
| `run` | no | `{ env, now, pid }`, injectable so a test can drive the run record |

Everything else (`forks` and isolated, the CI-only build cache, the local worker cap, the `json` run record, the verdict line) is the same everywhere on purpose.

A config that exports the result as it is type-checks under the shared base. One that exports a spread of it needs a type, or `tsc` stops with TS2883: either `defineConfig({ ...shared, … })` with `defineConfig` from `@rstest/core`, or `const config: RstestConfig = { ...shared, … }` with `import type { RstestConfig } from "@hey-proxie/toolchain/rstest-config"`.

### The verdict line

An agent's run ends in one line that starts `VERDICT`. A run passed only when it exits 0 and that line says `pass`.

A run that a signal ended (SIGINT, SIGTERM, SIGTSTP), or with a test file that has no result, is `VERDICT fail`, names up to 20 of those files, and never exits 0. CI and a person's terminal print the line only in that case. A run killed outright (SIGKILL) prints no line: take a run with no `VERDICT` line as red.

A file whose worker one of those signals killed counts as a file with no result, even where the run itself finished: it is named, and the line says `ended by` that signal. A worker killed with SIGKILL, or one that exits with a code, is a failure.

The files a run is to do are read by a plugin that `defineToolchainConfig` returns in `plugins`. Rstest does not hand a root config's plugins to its inline `projects`, so give each one `plugins: shared.plugins`; without it only the files that had started are named. A project in a config file of its own that calls `defineToolchainConfig` has them already. A run ended under `--onlyFailures` may also name files that option left out. A config that sets its own `plugins` keeps these beside them.

### `.github/dependabot-extra.json`

Read by `dependabot-config`. Any other key is refused, so no repository can opt out of the schedule or the groups.

| Key | What it does |
|---|---|
| `owner` | `{ "login": "<org or user>", "id": "<numeric id>" }`. With it, `--check` requires both Octo STS policies to name exactly that owner. Without it, the owner is read from the policies, which must agree with each other |
| `<ecosystem>.ignore` | `[{ "name", "reason" }]`: packages Dependabot must not propose, with why. Ecosystems: `npm`, `pip`, `github-actions` |
| `<ecosystem>.frozen` | the same shape, written as `FROZEN: <reason>`: packages a policy freezes. `--write` refuses to drop one that the committed `dependabot.yml` lists as it writes them: `# FROZEN: <reason>` above `- dependency-name:` |
| `npm.directories` | the directories updated, written as `directories:` of one entry (default: read from the tree) |
| `npm.versioning-strategy` | one of Dependabot's strategies, such as `increase` |

```json
{
  "owner": { "login": "my-org", "id": "123456" },
  "npm": { "directories": ["/", "/ui"], "frozen": [{ "name": "left-pad", "reason": "pinned by the deploy manifest" }], "ignore": [{ "name": "serve", "reason": "why" }] },
  "github-actions": { "ignore": [] }
}
```

### Helper options and environment variables

| Name | What it does | Default |
|---|---|---|
| `scope` of `isolation-gate`, `worktree-resolution` and `walk-scope-discovery` | the package scope (`"@acme"`) whose packages count as the repository's own | the scope of the root `package.json` name; an unscoped root with no `scope` throws |
| `names` of `walk-scope-discovery` (`packageIndex`, `declareWalkScope`) | unscoped package names that also count | none |
| `manifest` of `productHome(repoRoot, { manifest })` | the package that is the product, relative to `repoRoot` | `package.json` |
| `TOOLCHAIN_PROJECT_ROOT` | the project root `walk-scope` reads, with no fallback | unset |
| `TOOLCHAIN_ALLOW_FOREIGN_RESOLUTION` | lets `worktree-resolution` accept a resolution outside the worktree | unset |

## The bins

Each runs from the repository root with `pnpm exec <bin>` or `npx --yes --package @hey-proxie/toolchain <bin>`.

| Bin | One line |
|---|---|
| `layout-check [dir]` | fails on a workspace of one, a directory not named for its package, a second README or a leftover `lerna.json`; exit `0` clean, `1` a failure, `2` unreadable |
| `workflow-check [--root <dir>] [--write]` | fails on a job with no `timeout-minutes` (or one above 60 with no reason), a called workflow whose jobs have none, a newer push that does not end the older run, early ending set up wrong, and a job that holds `actions: write` and runs code; warns of a job that became slower; exit `0` clean, `1` a problem, `2` unreadable |
| `toolchain capabilities\|doctor\|check` | says what can be verified, whether it can and what would run, and runs it; see below; exit `0` pass or skipped, `1` failed, incomplete or refused, `2` infrastructure, unreadable or a wrong command line |
| `boundary-check --root=.` | lists what the tree reaches into another repository (`cross-repo-import`, `tool-path`, `laid-source`); never fails a build for what it lists; `--baseline=<json>` accepts known crossings |
| `js-to-ts [dir]` | renames `.js`/`.mjs`/`.cjs` sources to `.ts`, applies TypeScript's JSDoc fix, rewrites the paths and prints the residue; `--dry-run`, `--exclude <path>`, `--json` |
| `dependabot-config --write\|--check` | writes or checks `.github/dependabot.yml` and `.github/workflows/dependabot-auto.yml`; exit `0` in step, `1` drift, `2` unreadable, or `--write` refused because it would drop a freeze |

The one line for a consumer's `ci.yml` that checks the layout:

```yaml
- run: npx --yes --package @hey-proxie/toolchain layout-check
```

### `toolchain`: what can be verified

```sh
toolchain capabilities [--json]                                      # the checks, their config, cost and prerequisites
toolchain doctor [--json]                                            # whether the tools each check needs are there, and the command that fixes what is not
toolchain check --plan (--full | --changed [--base <ref>]) [--json]  # what a run would do
toolchain check (--full | --changed [--base <ref>]) [--json]         # run it
```

With `--json`, stdout holds one document (`schemas/verification.v1.json`, examples in `schemas/examples/` of this repository, types and a reader in `/verification`).

`capabilities`, `doctor` and `check --plan` run no code of the repository. An rstest config is code, so a plan says `files: null` with the reason `config-not-trusted`; `--trust-config` lets rstest load it and list the files. What `--changed` chooses is in the next section but one.

A check is an rstest suite of one package: its config is the one the `--config` of the package's scripts names, else its `rstest.config.*`. Where there are two candidates the answer is `refused`; pick one in `toolchain.config.json`: `{"rstest": {".": "path/to/config.mjs"}}` (the key is the package's directory). `lint`, `typecheck`, `posttest` and `test:*` scripts, and a `test` script that runs no rstest, are listed as `unmanaged`: `check` does not run them as such, and a `pass` says nothing of them.

#### `check`: run it, and know that it ran

`check` runs each package's `pretest` script (the root's too), then each check's suite once. The suite is the package's own `test` script where that runs rstest, through any scripts it runs by name, with its other steps, variables and options. Otherwise it is `rstest run` of the check's config. A `test` script that watches, or that runs part of the suite (`--changed`, `--related`, `--onlyFailures`, `--shard`, `-t`), is `refused`.

The result is read from a record the verdict reporter writes, never from what rstest printed, so the config must take its reporters from `defineToolchainConfig`, and a `--reporter` option in the script leaves no record. The record and rstest's own JSON report are under `node_modules/.cache/toolchain/` (the last 20 runs). With `--json`, what the run prints goes to stderr.

| Status | Means | Exit |
| --- | --- | --- |
| `pass` | every file has a result and at least one test ran | 0 |
| `skipped` | there was no work to do, and `reason` says why | 0 |
| `failed` | a test, a file, a `pretest` or rstest itself failed | 1 |
| `incomplete` | a file has no result | 1 |
| `refused` | no test ran, or the request cannot be met: a watching `test` script, say | 1 |
| `cancelled` | a signal ended the run | 128 plus its number |
| `infrastructure-error` | a dead worker, a missing tool, or a run that left no record (killed, or a lease the host refused) | 2, or 128 plus the signal that ended it |

The worst wins, in this order: `failed`, `infrastructure-error`, `cancelled`, `incomplete`, `refused`, `pass`, `skipped`.

#### `--changed`: only the tests a change needs

Selection starts in **shadow** mode: everything still runs, `fallbackReasons` holds `selection-in-shadow`, `selection.wouldSelect` says what would have run and why, and `selection.missed` names each failed test file that is not in it. **Stay in shadow until every miss is explained by `always`, and keep `--full` in CI**: selection is for the loop before it.

```json
{ "selection": { "mode": "on", "always": ["tests/contract/**"], "ignore": ["**/*.md"] } }
```

All of it is optional, in `toolchain.config.json`. `mode` is `shadow` (the default) or `on`; `always` names test files that run whatever changed; `ignore` names changed files that ask for no test. Both are globs from the repository's root, and the toolchain has no default for either.

What changed is the merge base of `HEAD` and the base (`--base`, else `origin/HEAD`, else `origin/main`) compared with the working tree, plus untracked files. A test is chosen when the repository's own `rstest list` says it reaches a changed file through its imports (`reaches:`) or takes it for changed by `forceRerunTriggers` (`rstest-changed`), when its text names the file (`names:`), when its package depends on the file's package (`depends-on:`), or when `always` names it.

**Everything runs**, and `fallbackReasons` says why, when:

| Reason | When |
| --- | --- |
| `not-reached:<path>` | no test imports a changed file: a deleted or renamed file, a type-only file, a file loaded by a computed `import()` or read by path, a document |
| `widens:<path>` | a changed `package.json`, lockfile, `tsconfig*.json`, rstest or Rslib config or a file it imports by path, `.npmrc`, `toolchain.config.json` or file under `.github/` |
| `too-many-files` | more than 20 files changed, not counting ignored ones |
| `no-base`, `no-merge-base`, `git-failed`, `not-the-repository-root` | what changed cannot be told |
| `selection-failed` | rstest could not answer |
| `script-cannot-select:<check>` | that check only: its `test` script is not commands joined by `&&` of which only the last runs rstest, with no argument but its config and no variable set |
| `provider-cannot-select:<check>` | that check only: its kind of check cannot choose |

A test that reads a file, rather than importing it, is seen only where the test file's own text names it: a path it builds, or one written in a helper, is not seen when another test imports the file. The same holds for a file a build step generates other files from: what is generated and git-ignored is not seen as changed. Shadow mode shows such a miss, and `always` closes it. A coverage threshold in the config measures only the chosen files, so it can turn a narrowed run red. With `on`, nothing changed, or only ignored files, is `skipped` with the reason `nothing-changed` or `no-test-selected`, and a chosen file with no result is `incomplete`. A plan chooses only with `--trust-config`, since asking rstest runs the config (`config-not-trusted`).

## Time limits, and a run that ends at its first failure

Two words are used in messages and here. An **ended run** is one in which a job failed or hit its limit, so the rest were cancelled. A **replaced run** is one a newer run took over.

Run the check in a job that `gate` needs:

```yaml
- run: npx --yes --package @hey-proxie/toolchain workflow-check
  env: { GH_TOKEN: "${{ github.token }}" }
```

`--write` gives each job that has no limit three times its longest successful time in the last 30 runs, rounded up to 5, from 5 to 60 minutes; a job with no measured run gets 30. It reads the times with `gh` and changes no limit that is there.

The warning compares, for each job of a workflow that `pull_request` or `merge_group` starts, the median of up to 5 successful runs in the last 7 days with that of the 7 days before, and warns from half as long again and 2 minutes more. It needs `gh` and `GH_TOKEN` (and `actions: read` on a private repository); where the times cannot be read it says so and does not fail.

A workflow that must keep older runs says why, above `on:` or `concurrency:`: `# workflow-check: keeps older runs: <reason>`.

### Ending a run early

Every job has a job `end-<job>` beside it. GitHub skips it while the job is well. When the job fails, or is cut at its time limit, it cancels the run. It holds `actions: write` and does nothing else, so that the token that cancels runs never reaches the repository's code or a dependency's.

```yaml
checks:
  runs-on: ubuntu-latest
  timeout-minutes: 15
  permissions: { contents: read }
  steps: [...]

end-checks:
  needs: checks
  if: ${{ github.event_name == 'pull_request' && !cancelled() && (needs.checks.result == 'failure' || needs.checks.result == 'cancelled') }}
  runs-on: ubuntu-latest
  timeout-minutes: 5
  permissions: { actions: write }
  steps:
    - uses: hey-proxie/toolchain/actions/end-run@<full sha of a release>
      with: { failed-job: checks }
```

A job cut at its time limit reads `cancelled`, where `failure()` is false, hence the `needs` results. Give the step no `name:`: `gate` finds the job that ended the run by it. A job that calls a reusable workflow is ended the same way. A matrix job is ended once all its legs are over.

`gate` runs even when the run was cancelled, and begins by reading why. It needs the `end-` jobs, so that it judges the run after it was ended:

```yaml
gate:
  needs: [checks, end-checks]
  if: ${{ always() && (!cancelled() || (github.actor != 'dependabot[bot]' && github.event.pull_request.head.repo.fork != true)) }}
  runs-on: ubuntu-latest
  timeout-minutes: 5
  permissions: { actions: write }
  steps:
    - uses: hey-proxie/toolchain/actions/run-verdict@<full sha of a release>
    # ... the repository's own step that reads needs.<job>.result ...
```

| In a workflow | Do this |
|---|---|
| A job must finish whatever else fails | name it in every `end-` job's `must-finish: <job>`, and give its own `end-` job `if: ${{ github.event_name == 'pull_request' && !cancelled() }}` |
| A job has `continue-on-error` | give it no `end-` job |

`workflow-check` refuses a job that holds `actions: write` and has a checkout, an install or a `run` of repository code, in any workflow. Only `pull_request` runs are ended: merge-queue, nightly, release, dispatched and measurement runs go to the end, so a red job in the queue leaves `gate` red as it would without this (not yet seen live). Nothing is ended on a fork's or Dependabot's runs. Rerun an ended run with **all** jobs.

## The Rslib presets

```ts
// rslib.config.ts
import { defineConfig } from "@rslib/core";
import { libraryPreset } from "@hey-proxie/toolchain/rslib-presets";
import pkg from "./package.json" with { type: "json" };

export default defineConfig(libraryPreset(pkg, { dir: import.meta.dirname }));
```

One entry per `exports` key, derived from the package's own `exports` map, so a subpath cannot be added to one and forgotten in the other. `entryProblems(pkg, entries)` proves it in a test. The preset leaves `new URL("./x", import.meta.url)` as written and builds into `dist` without emptying it, so a package does not set either in its own `rslib.config`.

## The `.mjs` ratchet

The count of `.js`/`.mjs`/`.cjs` source files may only go down. Commit `mjs-ratchet.baseline.json` at the root and add one test your `test` command already runs:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { checkMjsRatchet } from "@hey-proxie/toolchain/mjs-ratchet";

test("the .mjs count only goes down", () => {
  const result = checkMjsRatchet({ from: fileURLToPath(import.meta.url) });
  assert.ok(result.ok, result.message);
});
```

```json
{ "files": ["eslint.config.ts"], "exceptions": [{ "path": ".pnpmfile.cjs", "why": "pnpm reads only this name" }] }
```

`files` is the multiset of basenames. A basename absent from it, or present more often, fails; a drop passes and says the baseline can be lowered. `exceptions` is for a file whose tool reads only that name, each with a `why`. `writeLoweredBaseline({ from })` rewrites the baseline to what the tree holds and throws instead of raising it. Build output is any directory segment named exactly `dist`, `build`, `node_modules` or `generated`.

## Dependency updates

`dependabot-config --write` makes the repository's `.github/dependabot.yml` from the tree, and `--check` fails when the committed file is not exactly that output. Every ecosystem gets the same: weekly on Monday at 05:23 UTC; one group `<ecosystem>-minor-and-patch` for patch and minor updates, so a major is its own pull request; `commit-message.prefix: deps`; a 7-day cooldown; at most 10 open pull requests. The ecosystems are read from the tree: `npm` when a root `package.json` exists, `pip` for each directory holding a `requirements*.txt` or `pyproject.toml`, `github-actions` when `.github/workflows/` holds a file (and each local composite action).

It also writes `.github/workflows/dependabot-auto.yml`, which approves a Dependabot patch, minor or Actions update once `ci` is green and arms it, so no person or agent turn is needed. A major is never approved. The workflow mints as Octo STS under two policies the repository hand-writes, because their `sub` carries the repository's immutable ids: `.github/chainguard/dependabot-approve.sts.yaml` (permissions exactly `pull_requests: write`) and `.github/chainguard/dependabot-guard.sts.yaml` (`pull_requests: write` and `actions: write`). Both bind `subject` at `refs/heads/main`, `job_workflow_ref` to the repository's own `dependabot-auto.yml` and `event_name: workflow_run`; the approve policy also pins `actor_id: "49699333"` (`dependabot[bot]`). `--check` fails, naming the file and the field, when either differs or when another workflow submits an approving review.

## Building and checking this package

Everything runs from the repository root (`pnpm install` first): one `package.json`, one README, no workspace file.

| command | what it does |
|---|---|
| `pnpm run build` | `rslib build`: one `.mjs` and one `.d.ts` per `exports` key into `dist` |
| `pnpm run typecheck` | `tsc --noEmit` over every `.ts` in the repository, tests included |
| `pnpm run lint` | ESLint |
| `pnpm test` | `rstest run` on this repository's own config, which is `defineToolchainConfig` from the built package |
| `pnpm run consumer-check` | packs the tarball from a clean copy and runs three gates on it in empty folders: the quick start above; every export, declaration, bin and expected failure of the installed package; and six fixture repositories. `tsx scripts/compatibility/downstream.ts --matrix docs/consumers/revisions.json` is the opt-in run on the real consumers (`docs/consumers/compatibility.md`). `tsx scripts/clean-consumer.ts @hey-proxie/toolchain@<version or latest>` smoke-tests a published version, which says nothing about an unpublished tree |
| `pnpm run pack-check` | refuses a tarball that lacks a file the manifest points at |

CI's one required job, `gate`, runs them all. A release is a changeset (`pnpm exec changeset`); the push to `main` that carries it publishes with npm trusted publishing (OIDC) and provenance, and no token is stored anywhere.

Coming from this package's previous scope? See [MIGRATION.md](./MIGRATION.md).

## Licence

`Apache-2.0`. A test and build config that every repository imports must not pass copyleft terms to its importers.
