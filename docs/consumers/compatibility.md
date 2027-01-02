# The candidate against the real consumers (HEY-682)

Results of 1 and 2 January 2027, on Linux with Node 24.24.0, npm 11.21.3 and pnpm 10.34.5. The candidate is the tree at `a86edf4` (this work with
`main` up to HEY-683 and HEY-685), packed. Every consumer is at the commit `revisions.json` pins. All are public repositories.

## Run it

```bash
pnpm install --frozen-lockfile && pnpm run build
pnpm exec tsx scripts/compatibility/downstream.ts --matrix docs/consumers/revisions.json                      # every consumer, the canary first
pnpm exec tsx scripts/compatibility/downstream.ts --matrix docs/consumers/revisions.json --only documents     # one
```

`--out <dir>` writes one JSON file for each consumer, with the failing output the table below leaves out. A private repository cannot be fetched,
since no child has a token: supply a checkout with `--checkouts <dir>`, and keep that output out of public places. The environment of each child
is cleared and installs run no scripts, but the consumer's own build and tests do run, and a process can still read this machine's files by their
full path: run it only on repositories you trust. One run of all ten took about 40 minutes on a shared 16-core host, one consumer at a time.

What each consumer runs, and the differences expected of it, are in `downstream.json`.

`main` then moved to HEY-687, which changes what `dependabot-config --write` does with freezes. `control`, the consumer with freezes, was run again
on that tree and gave the same results. The other nine were not run again.

## Results

| Result | Rows | Meaning |
|---|---|---|
| `pass` | 61 | green today and with the candidate |
| `migration-difference` | 13 | red only with the candidate, for a change the consumer has to take when it upgrades |
| `harness-difference` | 1 | red only because the candidate is a local tarball |
| `baseline-failure` | 2 | red today |
| `candidate-regression` | 1 | red only with the candidate, and not declared before the run (finding 2) |
| `not run` | 9 | |
| `skipped` | 2 | |
| `platform-dependent` | 5 | |

## Findings

1. **One template change makes every consumer's generated files drift** (13 of the 14 red-with-candidate rows have this cause or `MIGRATION.md`'s).
   HEY-680 changed the rerun step of the generated `dependabot-auto.yml` (a cancelled run is rerun whole). `dependabot-config --check`, and each
   consumer's own test that calls it, is red until `dependabot-config --write` is run once. The headers also differ for the consumers on
   `@a11ign/toolchain`, and `control`'s test of `FROZEN` needs the `npm.frozen` entries of `MIGRATION.md`. The migration patches are HEY-687's.
2. **`atomaut` has the same drift**, from 0.21.1. It is reported as `candidate-regression` because its entry in `downstream.json` named no
   difference before the run, and it was not added afterwards. Nothing else of it differs: its rstest config and 30 tests that read the `VERDICT`
   line pass with the candidate. Its next upgrade needs `dependabot-config --write`.
3. **Product home** on `a11ign`: with no option it reads nothing (`null`) from the root manifest. With
   `manifest: "packages/cli/package.json"`, and scope discovery with `scope` and `names`, the output equals today's.
4. **Red today, and not from the candidate:** `a11ign`'s `dependabot-auto.yml` holds a local override, so `--check` is red with its own version;
   one Foresay test (the packed core with no Playwright) fails in this isolated copy, with and without the candidate. Why was not looked into.
5. **`documents` is suitable as the canary:** build, typecheck, its 50 tests (but for the one of finding 1), layout check and changesets ran.

Two differences, for the `tests` checks of `documents` and the two screenreader repositories, and the pattern for `control`'s, were written
after the first run of `documents` showed that its own test calls `--check`: the cause is the one already declared for the generated files.

## Each check

Commits are the consumer's. "Today" is the version its own install gives.

| Repository | Commit | Today | Check | Result | Detail |
|---|---|---|---|---|---|
| `documents` | 4904310 | 0.17.4 | install | pass | pnpm install --no-frozen-lockfile |
| `documents` | 4904310 | 0.17.4 | candidate loaded | pass | 1 importer(s): . |
| `documents` | 4904310 | 0.17.4 | used exports | pass | 9 names and specifiers from 4 specifiers, all there |
| `documents` | 4904310 | 0.17.4 | build preset | pass |  |
| `documents` | 4904310 | 0.17.4 | typecheck | pass |  |
| `documents` | 4904310 | 0.17.4 | tests | migration-difference | 50 passed today, 49 with the candidate; the consumer's own test of its generated policy (finding 1); only with the candidate: scripts/dependabot-config.test.ts > .github/dependabot.yml is exactly what `dependabot-config --write` produces (1) |
| `documents` | 4904310 | 0.17.4 | layout check | pass |  |
| `documents` | 4904310 | 0.17.4 | changeset config | pass |  |
| `documents` | 4904310 | 0.17.4 | generated dependency policy | migration-difference | generated files differ: run `dependabot-config --write` (finding 1) |
| `a11ign` | b358cd1 | 0.17.4 | install | pass | pnpm install --no-frozen-lockfile |
| `a11ign` | b358cd1 | 0.17.4 | candidate loaded | pass | 4 importer(s): ., packages/cli, packages/judge, packages/scorer |
| `a11ign` | b358cd1 | 0.17.4 | used exports | pass | 35 names and specifiers from 14 specifiers, all there |
| `a11ign` | b358cd1 | 0.17.4 | build preset | pass |  |
| `a11ign` | b358cd1 | 0.17.4 | one version in root, cli, judge and scorer | harness-difference | 10 passed today, 9 with the candidate; the test requires an exact registry version, so any local tarball fails it; only with the candidate: packages/guards/src/toolchain-package.test.ts > the root and the three building packages pin one exact registry version of the toolchain, and the lockfile resolves it without a link (1) |
| `a11ign` | b358cd1 | 0.17.4 | test config: the evidence tests | pass | 336 passed today, 336 with the candidate |
| `a11ign` | b358cd1 | 0.17.4 | scope discovery, scope and names given | pass |  |
| `a11ign` | b358cd1 | 0.17.4 | product home from packages/cli/package.json | pass |  |
| `a11ign` | b358cd1 | 0.17.4 | product home with no option | migration-difference | MIGRATION.md: the default manifest is package.json; pass manifest: "packages/cli/package.json"; only with the candidate: the output differs (1) |
| `a11ign` | b358cd1 | 0.17.4 | boundary report, advisory | pass |  |
| `a11ign` | b358cd1 | 0.17.4 | generated dependency policy | baseline-failure | the candidate was not run: nothing names what failed today; red today (output in the run's JSON) |
| `a11ign` | b358cd1 | 0.17.4 | the whole suite | not run | pnpm run test:all; the run is bounded to the tests that read the toolchain and one package |
| `a11ign` | b358cd1 | 0.17.4 | its three package gates | not run | they stay its own: consumer-gate.yml, gate:isolation and registry-consumer-gate.yml are held as constraints by the inventory scan |
| `announcement-emulator` | 30a1d62 | 0.17.4 | install | pass | pnpm install --no-frozen-lockfile |
| `announcement-emulator` | 30a1d62 | 0.17.4 | candidate loaded | pass | 1 importer(s): middleware |
| `announcement-emulator` | 30a1d62 | 0.17.4 | used exports | pass | 4 names and specifiers from 2 specifiers, all there |
| `announcement-emulator` | 30a1d62 | 0.17.4 | Foresay build preset | pass |  |
| `announcement-emulator` | 30a1d62 | 0.17.4 | typecheck | pass |  |
| `announcement-emulator` | 30a1d62 | 0.17.4 | Foresay tests with its own config | baseline-failure | 740 passed today, 740 with the candidate; red today: src/core-package.test.ts > the packed core is installed, type-checked and run with no Playwright |
| `announcement-emulator` | 30a1d62 | 0.17.4 | Foresay exports | pass |  |
| `announcement-emulator` | 30a1d62 | 0.17.4 | Python runtime tests | pass |  |
| `announcement-emulator` | 30a1d62 | 0.17.4 | generated dependency policy | migration-difference | generated files differ: run `dependabot-config --write` (finding 1) |
| `announcement-emulator` | 30a1d62 | 0.17.4 | the sample suite | skipped | pnpm run test:sample-suite needs Chromium; no browser is added |
| `announcement-emulator` | 30a1d62 | 0.17.4 | the other Python and agreement jobs | not run | they need the NVDA bundle that ci.yml builds |
| `lab` | 4996bb2 | 0.17.4 | install | pass | npm install |
| `lab` | 4996bb2 | 0.17.4 | candidate loaded | pass | 1 importer(s): temporary install |
| `lab` | 4996bb2 | 0.17.4 | used exports | pass | 53 names and specifiers from 14 specifiers, all there |
| `lab` | 4996bb2 | 0.17.4 | dist/layout-check.mjs by path | pass |  |
| `lab` | 4996bb2 | 0.17.4 | generated dependency policy | migration-difference | generated files differ: run `dependabot-config --write` (finding 1) |
| `lab` | 4996bb2 | 0.17.4 | still no lockfile | pass |  |
| `lab` | 4996bb2 | 0.17.4 | the lab tests | not run | its ci.yml lays the lab into a checkout of the core under packages/lab and installs that; only the names it imports are checked here |
| `screenreader-worker` | cdade21 | 0.17.2 | install | pass | pnpm install --no-frozen-lockfile |
| `screenreader-worker` | cdade21 | 0.17.2 | candidate loaded | pass | 1 importer(s): . |
| `screenreader-worker` | cdade21 | 0.17.2 | used exports | pass | 13 names and specifiers from 5 specifiers, all there |
| `screenreader-worker` | cdade21 | 0.17.2 | build preset | pass |  |
| `screenreader-worker` | cdade21 | 0.17.2 | typecheck | pass |  |
| `screenreader-worker` | cdade21 | 0.17.2 | tests | migration-difference | 3140 passed today, 3139 with the candidate; the consumer's own test of its generated policy (finding 1); only with the candidate: scripts/dependabot-config.test.ts > `dependabot-config --check` passes: the generated files and the two trust policies are what the installed toolchain requires (1) |
| `screenreader-worker` | cdade21 | 0.17.2 | layout check | pass |  |
| `screenreader-worker` | cdade21 | 0.17.2 | package check: npm pack | pass |  |
| `screenreader-worker` | cdade21 | 0.17.2 | generated dependency policy | migration-difference | generated files differ: run `dependabot-config --write` (finding 1) |
| `screenreader-worker` | cdade21 | 0.17.2 | a real screen reader | platform-dependent | shared infrastructure is only what the tests mock |
| `screenreader-worker` | cdade21 | 0.17.2 | Windows smoke test and Windows jobs | platform-dependent | this host is Linux; a Linux run cannot certify Windows behaviour |
| `screenreader-worker` | cdade21 | 0.17.2 | release and SBOM workflow pins | not run | read, not run: the pins are in docs/consumers/inventory.md, "Calls of reusable workflows" |
| `screenreader-fleet` | 63aeb8c | 0.17.4 | install | pass | pnpm install --no-frozen-lockfile |
| `screenreader-fleet` | 63aeb8c | 0.17.4 | candidate loaded | pass | 1 importer(s): . |
| `screenreader-fleet` | 63aeb8c | 0.17.4 | used exports | pass | 26 names and specifiers from 8 specifiers, all there |
| `screenreader-fleet` | 63aeb8c | 0.17.4 | build preset | pass |  |
| `screenreader-fleet` | 63aeb8c | 0.17.4 | typecheck | pass |  |
| `screenreader-fleet` | 63aeb8c | 0.17.4 | tests | migration-difference | 515 passed today, 514 with the candidate; the consumer's own test of its generated policy (finding 1); only with the candidate: scripts/dependabot-config.test.ts > .github/dependabot.yml is exactly what `dependabot-config --write` produces (1) |
| `screenreader-fleet` | 63aeb8c | 0.17.4 | layout check | pass |  |
| `screenreader-fleet` | 63aeb8c | 0.17.4 | package check: npm pack | pass |  |
| `screenreader-fleet` | 63aeb8c | 0.17.4 | generated dependency policy | migration-difference | generated files differ: run `dependabot-config --write` (finding 1) |
| `screenreader-fleet` | 63aeb8c | 0.17.4 | a real screen reader | platform-dependent | shared infrastructure is only what the tests mock |
| `screenreader-fleet` | 63aeb8c | 0.17.4 | Windows smoke test and Windows jobs | platform-dependent | this host is Linux; a Linux run cannot certify Windows behaviour |
| `screenreader-fleet` | 63aeb8c | 0.17.4 | release and SBOM workflow pins | not run | read, not run: the pins are in docs/consumers/inventory.md, "Calls of reusable workflows" |
| `control` | 472de22 | 0.17.3 | install | pass | pnpm install --no-frozen-lockfile |
| `control` | 472de22 | 0.17.3 | candidate loaded | pass | 1 importer(s): . |
| `control` | 472de22 | 0.17.3 | used exports | pass | 22 names and specifiers from 8 specifiers, all there |
| `control` | 472de22 | 0.17.3 | typecheck | pass |  |
| `control` | 472de22 | 0.17.3 | tests | migration-difference | 135 passed today, 133 with the candidate; MIGRATION.md: `FROZEN` is empty (its entries move into .github/dependabot-extra.json), and finding 1; only with the candidate: scripts/dependabot-config.test.ts > .github/dependabot.yml is exactly what `dependabot-config --write` produces, scripts/dependabot-config.test.ts > every package the fleet's pins manifest pins is frozen, so Dependabot never proposes it (2) |
| `control` | 472de22 | 0.17.3 | layout check | pass |  |
| `control` | 472de22 | 0.17.3 | declared range and resolved version | pass |  |
| `control` | 472de22 | 0.17.3 | generated dependency policy | migration-difference | generated files differ: run `dependabot-config --write` (finding 1) |
| `control` | 472de22 | 0.17.3 | ansible --syntax-check | not run | ansible-playbook is not on this host: ansible-playbook -i ansible/inventory.example.yml --syntax-check <playbook>; the toolchain has no part in it. Nothing was operated |
| `a11ign.github.io` | 76040ca | 0.17.4 | install | pass | npm install |
| `a11ign.github.io` | 76040ca | 0.17.4 | candidate loaded | pass | 1 importer(s): . |
| `a11ign.github.io` | 76040ca | 0.17.4 | used exports | skipped | its sources import nothing from the package |
| `a11ign.github.io` | 76040ca | 0.17.4 | generated dependency policy | migration-difference | generated files differ: run `dependabot-config --write` (finding 1) |
| `a11ign.github.io` | 76040ca | 0.17.4 | package-lock.json kept and the workflow still named ci | pass |  |
| `a11ign.github.io` | 76040ca | 0.17.4 | typecheck | pass |  |
| `a11ign.github.io` | 76040ca | 0.17.4 | the site build and deploy | not run | npm run check needs Chromium, and nothing is deployed |
| `nvda-speech-stream` | c7348f1 | 0.17.4 | install | pass | pnpm install --no-frozen-lockfile |
| `nvda-speech-stream` | c7348f1 | 0.17.4 | candidate loaded | pass | 1 importer(s): . |
| `nvda-speech-stream` | c7348f1 | 0.17.4 | used exports | pass | 2 names and specifiers from 1 specifiers, all there |
| `nvda-speech-stream` | c7348f1 | 0.17.4 | typecheck | pass |  |
| `nvda-speech-stream` | c7348f1 | 0.17.4 | tests | pass | 163 passed today, 163 with the candidate |
| `nvda-speech-stream` | c7348f1 | 0.17.4 | Python checks | pass |  |
| `nvda-speech-stream` | c7348f1 | 0.17.4 | generated dependency policy | migration-difference | generated files differ: run `dependabot-config --write` (finding 1) |
| `nvda-speech-stream` | c7348f1 | 0.17.4 | Windows smoke test and Windows jobs | platform-dependent | this host is Linux; a Linux run cannot certify Windows behaviour |
| `atomaut` | 826437c | 0.21.1 | install | pass | pnpm install --no-frozen-lockfile |
| `atomaut` | 826437c | 0.21.1 | candidate loaded | pass | 2 importer(s): ., ui |
| `atomaut` | 826437c | 0.21.1 | used exports | pass | 37 names and specifiers from 14 specifiers, all there |
| `atomaut` | 826437c | 0.21.1 | its rstest config and the tests that read the VERDICT line | pass | 30 passed today, 30 with the candidate |
| `atomaut` | 826437c | 0.21.1 | generated dependency policy | candidate-regression | generated `dependabot-auto.yml` differs (finding 2) |
| `atomaut` | 826437c | 0.21.1 | the whole suite and check:changed | not run | the scheduler is not copied or imported; see "atomaut as the newer-scope reference" |

## Not in the rollout

| Repository | Why |
|---|---|
| `.github` | it declares no toolchain and calls none of its workflows; nothing was run |
| `zz-throwaway-bots-level-3633`, `zz-throwaway-bots-team-flag-3633` | archived and empty |
| `zz-throwaway-rename-trial` | a throwaway repository |

## `atomaut` as the newer-scope reference

It locks 0.21.1. Read at the pinned commit; its scheduler is neither copied nor imported.

| | `atomaut` | The toolchain |
|---|---|---|
| Which tests run for a change | `scripts/check-changed`: the tests that import a changed file at any depth, with a fallback to the whole suite, and reuse of earlier results | helpers (`lib/changed-files`, `lib/changed-packages`, `lib/ci-changed`) and `forceRerunTriggers` for rstest's `--changed` |
| How many workers | from its job budget and the memory its command may use (`scripts/check-changed/test-workers.ts`) | half the cores off CI |
| Who waits for whom | suite slots and leases (`src/suite-slots`) | nothing: scheduling is not the toolchain's |
