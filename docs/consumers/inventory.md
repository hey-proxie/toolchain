# Toolchain consumers

Written by `scripts/consumer-inventory.ts`. Do not edit by hand.

## Counts

- Repositories: 14 (2 archived, 1 out-of-scope, 11 read)
- Repositories that declare the toolchain: 10, in 14 manifests
- Of them under a11ign: 9 repositories, 12 manifests
- Of them under hey-proxie: 1 repositories, 2 manifests
- Declarations of `@a11ign/toolchain@0.17.2`: 1
- Declarations of `@a11ign/toolchain@0.17.4`: 10
- Declarations of `@a11ign/toolchain@^0.17.3`: 1
- Declarations of `@hey-proxie/toolchain@0.21.1`: 1
- Declarations of `@hey-proxie/toolchain@^0.21.1`: 1
- Repositories calling release-per-merge: 8
- Repositories calling changeset-required: 6

## Repositories

| Repository | State | Commit | Default branch | Roles | Layout | Lockfiles | Use groups | Rollout |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| a11ign/.github | read | 78dbfde | main | no-package-manifest, shared-defaults | none | - | - | no: neither declares the toolchain nor calls its workflows |
| a11ign/a11ign | read | b358cd1 | main | github-action, publishes-packages | workspace | pnpm-lock.yaml | build-presets, guard-libraries, policy-generation, test-config, verdict | yes: declares the toolchain |
| a11ign/a11ign.github.io | read | 76040ca | main | private-package | single | package-lock.json | policy-generation | yes: declares the toolchain |
| a11ign/announcement-emulator | read | 30a1d62 | main | private-package | workspace | pnpm-lock.yaml | build-presets, policy-generation, test-config | yes: declares the toolchain |
| a11ign/control | read | 472de22 | main | private-package | single | pnpm-lock.yaml | guard-libraries, policy-generation, test-config | yes: declares the toolchain |
| a11ign/documents | read | 4904310 | main | publishes-packages | single | pnpm-lock.yaml | build-presets, guard-libraries, policy-generation, test-config | yes: declares the toolchain |
| a11ign/lab | read | 4996bb2 | main | private-package | single | - | cli-helpers, guard-libraries, policy-generation, test-config, verdict | yes: declares the toolchain |
| a11ign/nvda-speech-stream | read | c7348f1 | main | private-package | single | pnpm-lock.yaml | build-presets, policy-generation, test-config | yes: declares the toolchain |
| a11ign/screenreader-fleet | read | 63aeb8c | main | publishes-packages | single | pnpm-lock.yaml | build-presets, cli-helpers, guard-libraries, policy-generation, test-config | yes: declares the toolchain |
| a11ign/screenreader-worker | read | df29ace | main | publishes-packages | single | pnpm-lock.yaml | build-presets, guard-libraries, policy-generation, test-config | yes: declares the toolchain |
| a11ign/zz-throwaway-bots-level-3633 | archived | - | - | - | - | - | - | no: archived, and empty |
| a11ign/zz-throwaway-bots-team-flag-3633 | archived | - | - | - | - | - | - | no: archived, and empty |
| a11ign/zz-throwaway-rename-trial | out-of-scope | 505ddb5 | main | - | - | - | - | no: a throwaway repository, by its name |
| hey-proxie/atomaut | read | 826437c | main | publishes-packages | workspace | pnpm-lock.yaml, ui/pnpm-lock.yaml | cli-helpers, guard-libraries, policy-generation, test-config, verdict | yes: declares the toolchain |

## Manifests that declare the toolchain

| Repository | Manifest | Package | Range | Kind | Resolved | packageManager | engines.node |
| --- | --- | --- | --- | --- | --- | --- | --- |
| a11ign/a11ign | package.json | @a11ign/toolchain | 0.17.4 | devDependencies | 0.17.4 (pnpm-lock.yaml, importer .) | pnpm@10.34.5 | - |
| a11ign/a11ign | packages/cli/package.json | @a11ign/toolchain | 0.17.4 | devDependencies | 0.17.4 (pnpm-lock.yaml, importer packages/cli) | - | >=20 |
| a11ign/a11ign | packages/judge/package.json | @a11ign/toolchain | 0.17.4 | devDependencies | 0.17.4 (pnpm-lock.yaml, importer packages/judge) | - | >=20 |
| a11ign/a11ign | packages/scorer/package.json | @a11ign/toolchain | 0.17.4 | devDependencies | 0.17.4 (pnpm-lock.yaml, importer packages/scorer) | - | >=20 |
| a11ign/a11ign.github.io | package.json | @a11ign/toolchain | 0.17.4 | devDependencies | 0.17.4 (package-lock.json, importer .) | - | >=22.23.4 |
| a11ign/announcement-emulator | middleware/package.json | @a11ign/toolchain | 0.17.4 | devDependencies | 0.17.4 (pnpm-lock.yaml, importer middleware) | pnpm@10.34.5 | >=20 |
| a11ign/control | package.json | @a11ign/toolchain | ^0.17.3 | devDependencies | 0.17.3 (pnpm-lock.yaml, importer .) | pnpm@10.34.5 | >=22 |
| a11ign/documents | package.json | @a11ign/toolchain | 0.17.4 | devDependencies | 0.17.4 (pnpm-lock.yaml, importer .) | pnpm@10.34.5 | >=20 |
| a11ign/lab | package.json | @a11ign/toolchain | 0.17.4 | devDependencies | none: no lockfile | pnpm@10.34.5 | >=22 |
| a11ign/nvda-speech-stream | package.json | @a11ign/toolchain | 0.17.4 | devDependencies | 0.17.4 (pnpm-lock.yaml, importer .) | pnpm@10.34.5 | >=22.18.0 |
| a11ign/screenreader-fleet | package.json | @a11ign/toolchain | 0.17.4 | devDependencies | 0.17.4 (pnpm-lock.yaml, importer .) | pnpm@10.34.5 | >=22.15.0 |
| a11ign/screenreader-worker | package.json | @a11ign/toolchain | 0.17.2 | devDependencies | 0.17.2 (pnpm-lock.yaml, importer .) | pnpm@10.34.5 | >=24 |
| hey-proxie/atomaut | package.json | @hey-proxie/toolchain | ^0.21.1 | dependencies | 0.21.1 (pnpm-lock.yaml, importer .) | - | >=24 |
| hey-proxie/atomaut | ui/package.json | @hey-proxie/toolchain | 0.21.1 | devDependencies | 0.21.1 (ui/pnpm-lock.yaml, importer .) | - | >=24 |

Peer resolutions of each copy are in the JSON.

## Indirect versions

Copies another package asks for.

| Repository | Lockfile | Copy | Asked for by |
| --- | --- | --- | --- |
| a11ign/a11ign | pnpm-lock.yaml | @a11ign/toolchain@0.5.0 | @a11ign/screenreader-fleet@0.11.0 |
| a11ign/a11ign | pnpm-lock.yaml | @a11ign/toolchain@0.15.0 | @a11ign/screenreader-fleet@0.14.0 |

## Calls of reusable workflows

| Repository | Workflow | Job | Calls | Pin | Inputs |
| --- | --- | --- | --- | --- | --- |
| a11ign/a11ign | .github/workflows/release.yml | release | hey-proxie/toolchain/.github/workflows/release-per-merge.yml@7b8fe584676232fecce1c3c1e626105b04874b4e | sha | dist-tag=next; gate-check=gate; kind=npm; node-version=24; python-requirements=packages/scorer/requirements.txt |
| a11ign/announcement-emulator | .github/workflows/release.yml | release | hey-proxie/toolchain/.github/workflows/release-per-merge.yml@1aa1808e3b9696625a911fe41840311fb987eeba | sha | after-version=sh middleware/release/after-version.sh; dist-tag=preview; gate-check=gate; kind=npm; lone-package-dir=middleware; release-files=release-files |
| a11ign/control | .github/workflows/ci.yml | changeset | hey-proxie/toolchain/.github/workflows/changeset-required.yml@1aa1808e3b9696625a911fe41840311fb987eeba | sha | releasable-paths=src/ ansible/ layers.json deploy-pins.json |
| a11ign/control | .github/workflows/release.yml | release | hey-proxie/toolchain/.github/workflows/release-per-merge.yml@1aa1808e3b9696625a911fe41840311fb987eeba | sha | gate-check=gate; kind=tag |
| a11ign/documents | .github/workflows/ci.yml | changeset | hey-proxie/toolchain/.github/workflows/changeset-required.yml@1aa1808e3b9696625a911fe41840311fb987eeba | sha | releasable-paths=src/ |
| a11ign/documents | .github/workflows/release.yml | release | hey-proxie/toolchain/.github/workflows/release-per-merge.yml@1aa1808e3b9696625a911fe41840311fb987eeba | sha | gate-check=gate; kind=npm |
| a11ign/lab | .github/workflows/ci.yml | changeset | hey-proxie/toolchain/.github/workflows/changeset-required.yml@1aa1808e3b9696625a911fe41840311fb987eeba | sha | releasable-paths=src/ scripts/ baselines/ rule-ownership.json CLAUDE.md |
| a11ign/lab | .github/workflows/release.yml | release | hey-proxie/toolchain/.github/workflows/release-per-merge.yml@1aa1808e3b9696625a911fe41840311fb987eeba | sha | gate-check=gate; kind=tag |
| a11ign/screenreader-fleet | .github/workflows/ci.yml | changeset | hey-proxie/toolchain/.github/workflows/changeset-required.yml@1aa1808e3b9696625a911fe41840311fb987eeba | sha | releasable-paths=src/ |
| a11ign/screenreader-fleet | .github/workflows/release.yml | release | hey-proxie/toolchain/.github/workflows/release-per-merge.yml@7b8fe584676232fecce1c3c1e626105b04874b4e | sha | gate-check=gate; kind=npm |
| a11ign/screenreader-worker | .github/workflows/ci.yml | changeset | hey-proxie/toolchain/.github/workflows/changeset-required.yml@1aa1808e3b9696625a911fe41840311fb987eeba | sha | releasable-paths=src/ |
| a11ign/screenreader-worker | .github/workflows/release.yml | release | hey-proxie/toolchain/.github/workflows/release-per-merge.yml@7b8fe584676232fecce1c3c1e626105b04874b4e | sha | gate-check=gate; kind=npm; node-version=24 |
| hey-proxie/atomaut | .github/workflows/ci.yml | changeset | hey-proxie/toolchain/.github/workflows/changeset-required.yml@0dd8c879e6cdc91b1bc8e18586ec6d6f9e8b17ea | sha | releasable-paths=src/ |
| hey-proxie/atomaut | .github/workflows/release.yml | release | hey-proxie/toolchain/.github/workflows/release-per-merge.yml@c130b5f266c5bc5323a0dc643d17b350968e6f7c | sha | gate-check=gate; kind=tag; node-version=22.22.1; pnpm-version=10.34.5 |

## Local copies and generated workflows

| Repository | Workflow | Origin | Triggers |
| --- | --- | --- | --- |
| a11ign/.github | .github/workflows/auto-arm.yml | local-copy | pull_request, pull_request_review, push, workflow_dispatch |
| a11ign/a11ign | .github/workflows/auto-arm.yml | local-copy | pull_request, pull_request_review, push, workflow_dispatch, workflow_run |
| a11ign/a11ign | .github/workflows/consumer-gate.yml | generated | workflow_call, workflow_dispatch |
| a11ign/a11ign | .github/workflows/dependabot-auto.yml | generated | workflow_run |
| a11ign/a11ign.github.io | .github/workflows/auto-arm.yml | local-copy | pull_request, pull_request_review, push, workflow_dispatch |
| a11ign/a11ign.github.io | .github/workflows/dependabot-auto.yml | generated | workflow_run |
| a11ign/announcement-emulator | .github/workflows/auto-arm.yml | local-copy | pull_request, pull_request_review, push, workflow_dispatch |
| a11ign/announcement-emulator | .github/workflows/dependabot-auto.yml | generated | workflow_run |
| a11ign/control | .github/workflows/auto-arm.yml | local-copy | pull_request, pull_request_review, push, workflow_dispatch |
| a11ign/control | .github/workflows/dependabot-auto.yml | generated | workflow_run |
| a11ign/documents | .github/workflows/auto-arm.yml | local-copy | pull_request, pull_request_review, push, workflow_dispatch |
| a11ign/documents | .github/workflows/dependabot-auto.yml | generated | workflow_run |
| a11ign/lab | .github/workflows/auto-arm.yml | local-copy | pull_request, pull_request_review, push, workflow_dispatch |
| a11ign/lab | .github/workflows/dependabot-auto.yml | generated | workflow_run |
| a11ign/nvda-speech-stream | .github/workflows/auto-arm.yml | local-copy | pull_request, pull_request_review, push, workflow_dispatch |
| a11ign/nvda-speech-stream | .github/workflows/dependabot-auto.yml | generated | workflow_run |
| a11ign/screenreader-fleet | .github/workflows/auto-arm.yml | local-copy | pull_request, pull_request_review, push, workflow_dispatch |
| a11ign/screenreader-fleet | .github/workflows/dependabot-auto.yml | generated | workflow_run |
| a11ign/screenreader-worker | .github/workflows/auto-arm.yml | local-copy | pull_request, pull_request_review, push, workflow_dispatch |
| a11ign/screenreader-worker | .github/workflows/dependabot-auto.yml | generated | workflow_run |
| hey-proxie/atomaut | .github/workflows/auto-arm.yml | local-copy | pull_request, pull_request_review, schedule, workflow_dispatch |
| hey-proxie/atomaut | .github/workflows/dependabot-auto.yml | generated | workflow_run |

## Release gates

| Repository | Workflow | Job | Needs | gate-check |
| --- | --- | --- | --- | --- |
| a11ign/a11ign | .github/workflows/release.yml | release | action-smoke, capture-regression, consumer-gate, guards, lab-release-checks | gate |
| a11ign/announcement-emulator | .github/workflows/release.yml | release | bundles, plan, spike | gate |
| a11ign/control | .github/workflows/release.yml | release | - | gate |
| a11ign/documents | .github/workflows/release.yml | release | - | gate |
| a11ign/lab | .github/workflows/release.yml | release | gate | gate |
| a11ign/screenreader-fleet | .github/workflows/release.yml | release | - | gate |
| a11ign/screenreader-worker | .github/workflows/release.yml | release | - | gate |
| hey-proxie/atomaut | .github/workflows/release.yml | release | consumer-check | gate |

## Required checks named in repository files

Branch protection and trust settings were not read: YAML cannot show them.

| Repository | File | Checks |
| --- | --- | --- |
| a11ign/.github | .github/rulesets/merge-queue-main.json | gate |
| a11ign/a11ign.github.io | .github/rulesets/merge-queue-main.json | gate |
| a11ign/announcement-emulator | .github/rulesets/merge-queue-main.json | gate |
| a11ign/nvda-speech-stream | .github/rulesets/merge-queue-main.json | gate |

## Dependabot config

| Repository | Written | Extra config | Updates |
| --- | --- | --- | --- |
| a11ign/a11ign | generated | yes | github-actions /; npm /; pip / /packages/scorer |
| a11ign/a11ign.github.io | generated | no | github-actions /; npm / |
| a11ign/announcement-emulator | generated | no | github-actions /; npm / |
| a11ign/control | generated | no | github-actions / /.github/actions/ansible-collections; npm / |
| a11ign/documents | generated | no | github-actions /; npm / |
| a11ign/lab | generated | yes | github-actions /; npm / |
| a11ign/nvda-speech-stream | generated | no | github-actions /; npm / |
| a11ign/screenreader-fleet | generated | yes | github-actions /; npm / |
| a11ign/screenreader-worker | generated | no | github-actions /; npm / |
| hey-proxie/atomaut | generated | yes | github-actions /; npm / /ui |

## Package version drift

| Subject | Repository | Where | Value | Most have |
| --- | --- | --- | --- | --- |
| declared range | a11ign/control | package.json | @a11ign/toolchain@^0.17.3 | @a11ign/toolchain@0.17.4 |
| declared range | a11ign/screenreader-worker | package.json | @a11ign/toolchain@0.17.2 | @a11ign/toolchain@0.17.4 |
| resolved version | a11ign/control | package.json | @a11ign/toolchain@0.17.3 | @a11ign/toolchain@0.17.4 |
| resolved version | a11ign/screenreader-worker | package.json | @a11ign/toolchain@0.17.2 | @a11ign/toolchain@0.17.4 |

## Workflow pin drift

| Subject | Repository | Where | Value | Most have |
| --- | --- | --- | --- | --- |
| changeset-required | hey-proxie/atomaut | .github/workflows/ci.yml job changeset | 0dd8c879e6cdc91b1bc8e18586ec6d6f9e8b17ea | 1aa1808e3b9696625a911fe41840311fb987eeba |
| release-per-merge | a11ign/a11ign | .github/workflows/release.yml job release | 7b8fe584676232fecce1c3c1e626105b04874b4e | 1aa1808e3b9696625a911fe41840311fb987eeba |
| release-per-merge | a11ign/screenreader-fleet | .github/workflows/release.yml job release | 7b8fe584676232fecce1c3c1e626105b04874b4e | 1aa1808e3b9696625a911fe41840311fb987eeba |
| release-per-merge | a11ign/screenreader-worker | .github/workflows/release.yml job release | 7b8fe584676232fecce1c3c1e626105b04874b4e | 1aa1808e3b9696625a911fe41840311fb987eeba |
| release-per-merge | hey-proxie/atomaut | .github/workflows/release.yml job release | c130b5f266c5bc5323a0dc643d17b350968e6f7c | 1aa1808e3b9696625a911fe41840311fb987eeba |

## Configuration differences

| Subject | Repository | Where | Value | Most have |
| --- | --- | --- | --- | --- |
| engines.node | a11ign/a11ign | package.json, packages/cli/package.json, packages/judge/package.json, packages/scorer/package.json | >=20, none | >=24 |
| engines.node | a11ign/a11ign.github.io | package.json | >=22.23.4 | >=24 |
| engines.node | a11ign/announcement-emulator | middleware/package.json | >=20 | >=24 |
| engines.node | a11ign/control | package.json | >=22 | >=24 |
| engines.node | a11ign/documents | package.json | >=20 | >=24 |
| engines.node | a11ign/lab | package.json | >=22 | >=24 |
| engines.node | a11ign/nvda-speech-stream | package.json | >=22.18.0 | >=24 |
| engines.node | a11ign/screenreader-fleet | package.json | >=22.15.0 | >=24 |
| extends the shared tsconfig base | a11ign/a11ign.github.io | - | no | yes |
| extends the shared tsconfig base | a11ign/control | - | no | yes |
| extends the shared tsconfig base | a11ign/lab | - | no | yes |
| lockfile | a11ign/a11ign.github.io | - | package-lock.json | pnpm-lock.yaml |
| lockfile | a11ign/lab | - | none | pnpm-lock.yaml |
| packageManager | a11ign/a11ign.github.io | package.json | none | pnpm@10.34.5 |
| rstest config | a11ign/a11ign | - | scripts/rstest/rstest.config.ts | rstest.config.ts |
| rstest config | a11ign/a11ign.github.io | - | none | rstest.config.ts |
| rstest config | a11ign/announcement-emulator | - | middleware/rstest.config.mjs | rstest.config.ts |
| rstest config | a11ign/control | - | scripts/rstest/rstest.config.ts | rstest.config.ts |
| rstest config | a11ign/lab | - | scripts/rstest/rstest.config.ts | rstest.config.ts |

## Intended exceptions

| Subject | Repository | Where | Value | Reason |
| --- | --- | --- | --- | --- |
| declared range | hey-proxie/atomaut | package.json | @hey-proxie/toolchain@^0.21.1 | The newer-scope reference: it already uses @hey-proxie/toolchain 0.21, and it is not a consumer that is being moved. |
| declared range | hey-proxie/atomaut | ui/package.json | @hey-proxie/toolchain@0.21.1 | The newer-scope reference: it already uses @hey-proxie/toolchain 0.21, and it is not a consumer that is being moved. |
| resolved version | hey-proxie/atomaut | package.json | @hey-proxie/toolchain@0.21.1 | The newer-scope reference: it already uses @hey-proxie/toolchain 0.21, and it is not a consumer that is being moved. |
| resolved version | hey-proxie/atomaut | ui/package.json | @hey-proxie/toolchain@0.21.1 | The newer-scope reference: it already uses @hey-proxie/toolchain 0.21, and it is not a consumer that is being moved. |
| dependency kind | hey-proxie/atomaut | package.json | dependencies, devDependencies | The newer-scope reference keeps its own settings, such as its rstest config in scripts/rstest/; it is not part of the rollout. |
| extends the shared tsconfig base | hey-proxie/atomaut | - | no | The newer-scope reference keeps its own settings, such as its rstest config in scripts/rstest/; it is not part of the rollout. |
| lockfile | hey-proxie/atomaut | - | pnpm-lock.yaml, ui/pnpm-lock.yaml | The newer-scope reference keeps its own settings, such as its rstest config in scripts/rstest/; it is not part of the rollout. |
| packageManager | hey-proxie/atomaut | package.json | none | The newer-scope reference keeps its own settings, such as its rstest config in scripts/rstest/; it is not part of the rollout. |
| rstest config | hey-proxie/atomaut | - | scripts/rstest/rstest.config.ts, ui/rstest.config.ts | The newer-scope reference keeps its own settings, such as its rstest config in scripts/rstest/; it is not part of the rollout. |

## Constraints the later phases must keep

| Repository | Where | Constraint | Line still there |
| --- | --- | --- | --- |
| a11ign/a11ign | .github/workflows/ci.yml:37 | Package gate 2 of 3: packed tarball isolation (`gate:isolation`) is a separate gate, run from release.yml. | yes |
| a11ign/a11ign | .github/workflows/ci.yml:337 | The boundary-check report is advisory and stays so. | yes |
| a11ign/a11ign | .github/workflows/consumer-gate.yml:1 | Package gate 1 of 3: the README quickstart consumer gate is generated from README.md and must stay generated. | yes |
| a11ign/a11ign | .github/workflows/registry-consumer-gate.yml:39 | Package gate 3 of 3: the registry consumer gate reads what is published, not the tree. | yes |
| a11ign/a11ign | packages/guards/src/toolchain-package.test.ts:66 | The root, cli, judge and scorer pin one exact registry version of the toolchain, and the lockfile resolves it without a link. | yes |
| a11ign/a11ign.github.io | .github/workflows/checks.yml:1 | The workflow in checks.yml is named `ci`: dependabot-auto.yml starts on that name. | yes |
| a11ign/a11ign.github.io | .github/workflows/dependabot-auto.yml:16 | Dependency automation is triggered by the workflow named `ci`. | yes |
| a11ign/announcement-emulator | .github/workflows/ci.yml:75 | The Python runtime and agreement suites run in jobs of their own. | NO: the line changed |
| a11ign/announcement-emulator | middleware/rstest.config.mjs:4 | Foresay's rstest config extends defineToolchainConfig with its own includes. | yes |
| a11ign/announcement-emulator | middleware/rstest.config.mjs:9 | Each test run gets a private TMPDIR from a globalSetup of its own. | yes |
| a11ign/control | .github/workflows/ci.yml:121 | Infrastructure is checked with --syntax-check and never operated. | yes |
| a11ign/control | package.json:67 | control removes the fleet package's dependency on the toolchain, so the production install beside the fleet key has no test runner. | yes |
| a11ign/control | package.json:75 | control declares a range, ^0.17.3, where the others pin a version. | yes |
| a11ign/control | scripts/rstest/rstest.config.ts:17 | control's own test config covers scripts/ only; the packages/control tests run from another repository's config. | yes |
| a11ign/lab | .github/workflows/ci.yml:99 | The lab has no lockfile and its CI installs the toolchain by npm into the runner's temporary folder: check that before adding one. | yes |
| a11ign/lab | .github/workflows/ci.yml:109 | The lab runs dist/layout-check.mjs by path. | yes |
| a11ign/lab | .github/workflows/ci.yml:114 | The lab runs dist/dependabot-config.mjs by path. | yes |
| a11ign/nvda-speech-stream | .github/workflows/ci.yml:55 | The checks are mixed-language: Python suites beside the Node ones. | yes |
| a11ign/nvda-speech-stream | .github/workflows/windows-smoke.yml:22 | The smoke test runs on Windows only; a Linux run cannot certify it. | yes |

## Differences from the reference snapshot

| Repository | Subject | Snapshot | This scan | Cause |
| --- | --- | --- | --- | --- |
| a11ign/a11ign | commit | 6b0190f59b030cc175a24cf12af63744010e2eb1 | b358cd19ffece5729092f50dee069fd7ad3f6a57 | new commits on the default branch since the snapshot |
| a11ign/announcement-emulator | commit | 37ec96f737a9a35d77009c22c89c7cc919e1d39b | 30a1d62143ab04e17db122c22535b673e2579939 | new commits on the default branch since the snapshot |
| a11ign/control | commit | 13baa96ff495640d88f10a208dc00d59a0e062b5 | 472de2287e473b369c057052d44982ff5b4130cf | new commits on the default branch since the snapshot |
| a11ign/nvda-speech-stream | commit | bcdf88382766a3db0b89f6689497d6a524f3942d | c7348f1bd4741fb65ec814d83c55a7da6863f0af | new commits on the default branch since the snapshot |
| a11ign/screenreader-fleet | commit | a0b8bad495045bf576980483cee7e6a249288941 | 63aeb8cff18e8e62eabc38acd6ca3590d75f9e9e | new commits on the default branch since the snapshot |
| a11ign/screenreader-worker | commit | 56cb6a83823bd33dea87c9dc6969f1e563aa4aeb | df29ace6d6b4147b518855ff8bc1af5fafc762f4 | new commits on the default branch since the snapshot |
| a11ign/zz-throwaway-rename-trial | repository | listed | out-of-scope | a throwaway repository, by its name |
| hey-proxie/atomaut | repository | not listed | read | the snapshot did not list it |

## Files listed and not read

None.

## Executed uses

### a11ign/a11ign

124 executed, 6 in documents, 57 historical, 0 in test fixtures.

- config-text (1): [.c8rc.json:46](https://github.com/a11ign/a11ign/blob/b358cd19ffece5729092f50dee069fd7ad3f6a57/.c8rc.json#L46)
- dist-path lib (2): [packages/guards/src/bootstrap-copies-changed-match-toolchain.test.ts:40](https://github.com/a11ign/a11ign/blob/b358cd19ffece5729092f50dee069fd7ad3f6a57/packages/guards/src/bootstrap-copies-changed-match-toolchain.test.ts#L40), [packages/guards/src/bootstrap-copies-gate-match-toolchain.test.ts:49](https://github.com/a11ign/a11ign/blob/b358cd19ffece5729092f50dee069fd7ad3f6a57/packages/guards/src/bootstrap-copies-gate-match-toolchain.test.ts#L49)
- dist-path lib/test-memory-cap (1): [scripts/git-hooks/pre-push:606](https://github.com/a11ign/a11ign/blob/b358cd19ffece5729092f50dee069fd7ad3f6a57/scripts/git-hooks/pre-push#L606)
- generated-file (2): [.github/dependabot.yml:1](https://github.com/a11ign/a11ign/blob/b358cd19ffece5729092f50dee069fd7ad3f6a57/.github/dependabot.yml#L1), [.github/workflows/dependabot-auto.yml:1](https://github.com/a11ign/a11ign/blob/b358cd19ffece5729092f50dee069fd7ad3f6a57/.github/workflows/dependabot-auto.yml#L1)
- import dependabot-config (1): [packages/guards/src/dependabot-config.test.ts:17](https://github.com/a11ign/a11ign/blob/b358cd19ffece5729092f50dee069fd7ad3f6a57/packages/guards/src/dependabot-config.test.ts#L17)
- import lib/git-sandbox (13): [packages/guards/src/bootstrap-copies-changed-match-toolchain.test.ts:23](https://github.com/a11ign/a11ign/blob/b358cd19ffece5729092f50dee069fd7ad3f6a57/packages/guards/src/bootstrap-copies-changed-match-toolchain.test.ts#L23), [packages/guards/src/bootstrap-copies-gate-match-toolchain.test.ts:31](https://github.com/a11ign/a11ign/blob/b358cd19ffece5729092f50dee069fd7ad3f6a57/packages/guards/src/bootstrap-copies-gate-match-toolchain.test.ts#L31), [packages/guards/src/changed-packages.test.ts:23](https://github.com/a11ign/a11ign/blob/b358cd19ffece5729092f50dee069fd7ad3f6a57/packages/guards/src/changed-packages.test.ts#L23) and 10 more
- import lib/local-import-closure (3): [packages/guards/src/layer-edges.ts:39](https://github.com/a11ign/a11ign/blob/b358cd19ffece5729092f50dee069fd7ad3f6a57/packages/guards/src/layer-edges.ts#L39), [packages/guards/src/release-jobs-clone-the-tool.test.ts:32](https://github.com/a11ign/a11ign/blob/b358cd19ffece5729092f50dee069fd7ad3f6a57/packages/guards/src/release-jobs-clone-the-tool.test.ts#L32), [packages/guards/src/tree-wide-guards.ts:24](https://github.com/a11ign/a11ign/blob/b358cd19ffece5729092f50dee069fd7ad3f6a57/packages/guards/src/tree-wide-guards.ts#L24)
- import lib/source-text (11): [packages/cli/src/cli.test.ts:35](https://github.com/a11ign/a11ign/blob/b358cd19ffece5729092f50dee069fd7ad3f6a57/packages/cli/src/cli.test.ts#L35), [packages/cli/src/left-site-acceptance.test.ts:18](https://github.com/a11ign/a11ign/blob/b358cd19ffece5729092f50dee069fd7ad3f6a57/packages/cli/src/left-site-acceptance.test.ts#L18), [packages/cli/src/multi-page.test.ts:22](https://github.com/a11ign/a11ign/blob/b358cd19ffece5729092f50dee069fd7ad3f6a57/packages/cli/src/multi-page.test.ts#L22) and 8 more
- import lib/test-memory-cap (1): [packages/guards/src/assert-glob-not-empty.ts:42](https://github.com/a11ign/a11ign/blob/b358cd19ffece5729092f50dee069fd7ad3f6a57/packages/guards/src/assert-glob-not-empty.ts#L42)
- import lib/tree-wide-guard (6): [packages/guards/src/entry-points.test.ts:21](https://github.com/a11ign/a11ign/blob/b358cd19ffece5729092f50dee069fd7ad3f6a57/packages/guards/src/entry-points.test.ts#L21), [packages/guards/src/layer-edges.test.ts:25](https://github.com/a11ign/a11ign/blob/b358cd19ffece5729092f50dee069fd7ad3f6a57/packages/guards/src/layer-edges.test.ts#L25), [packages/guards/src/packed-manifests.test.ts:14](https://github.com/a11ign/a11ign/blob/b358cd19ffece5729092f50dee069fd7ad3f6a57/packages/guards/src/packed-manifests.test.ts#L14) and 3 more
- import lib/walk-scope (1): [packages/guards/src/walk-scope-copy-matches-toolchain.test.ts:103](https://github.com/a11ign/a11ign/blob/b358cd19ffece5729092f50dee069fd7ad3f6a57/packages/guards/src/walk-scope-copy-matches-toolchain.test.ts#L103)
- import lib/walk-scope-declaration (1): [packages/guards/src/walk-scope.ts:38](https://github.com/a11ign/a11ign/blob/b358cd19ffece5729092f50dee069fd7ad3f6a57/packages/guards/src/walk-scope.ts#L38)
- import lib/walk-scope-discovery (1): [packages/guards/src/walk-scope.ts:713](https://github.com/a11ign/a11ign/blob/b358cd19ffece5729092f50dee069fd7ad3f6a57/packages/guards/src/walk-scope.ts#L713)
- import lib/worktree-resolution (2): [packages/guards/src/assert-glob-not-empty.ts:41](https://github.com/a11ign/a11ign/blob/b358cd19ffece5729092f50dee069fd7ad3f6a57/packages/guards/src/assert-glob-not-empty.ts#L41), [packages/guards/src/worktree-resolution.test.ts:16](https://github.com/a11ign/a11ign/blob/b358cd19ffece5729092f50dee069fd7ad3f6a57/packages/guards/src/worktree-resolution.test.ts#L16)
- import merge-child-coverage (1): [scripts/coverage.ts:38](https://github.com/a11ign/a11ign/blob/b358cd19ffece5729092f50dee069fd7ad3f6a57/scripts/coverage.ts#L38)
- import mjs-ratchet (1): [packages/guards/src/mjs-ratchet.test.ts:18](https://github.com/a11ign/a11ign/blob/b358cd19ffece5729092f50dee069fd7ad3f6a57/packages/guards/src/mjs-ratchet.test.ts#L18)
- import rslib-presets (3): [packages/cli/rslib.config.ts:4](https://github.com/a11ign/a11ign/blob/b358cd19ffece5729092f50dee069fd7ad3f6a57/packages/cli/rslib.config.ts#L4), [packages/judge/rslib.config.ts:4](https://github.com/a11ign/a11ign/blob/b358cd19ffece5729092f50dee069fd7ad3f6a57/packages/judge/rslib.config.ts#L4), [packages/scorer/rslib.config.ts:4](https://github.com/a11ign/a11ign/blob/b358cd19ffece5729092f50dee069fd7ad3f6a57/packages/scorer/rslib.config.ts#L4)
- import rstest-config (1): [scripts/rstest/rstest.config.ts:23](https://github.com/a11ign/a11ign/blob/b358cd19ffece5729092f50dee069fd7ad3f6a57/scripts/rstest/rstest.config.ts#L23)
- npx (1): [packages/guards/src/boundary-report-job.test.ts:58](https://github.com/a11ign/a11ign/blob/b358cd19ffece5729092f50dee069fd7ad3f6a57/packages/guards/src/boundary-report-job.test.ts#L58)
- npx boundary-check (1): [.github/workflows/ci.yml:345](https://github.com/a11ign/a11ign/blob/b358cd19ffece5729092f50dee069fd7ad3f6a57/.github/workflows/ci.yml#L345)
- reusable-workflow release-per-merge (1): [.github/workflows/release.yml:500](https://github.com/a11ign/a11ign/blob/b358cd19ffece5729092f50dee069fd7ad3f6a57/.github/workflows/release.yml#L500)
- subpath lib/git-sandbox (1): [packages/guards/src/git-spawn-scrubbed.ts:34](https://github.com/a11ign/a11ign/blob/b358cd19ffece5729092f50dee069fd7ad3f6a57/packages/guards/src/git-spawn-scrubbed.ts#L34)
- subpath lib/tree-wide-guard (1): [packages/guards/src/tree-wide-guards.ts:31](https://github.com/a11ign/a11ign/blob/b358cd19ffece5729092f50dee069fd7ad3f6a57/packages/guards/src/tree-wide-guards.ts#L31)
- test-asserts-name (31): [packages/guards/src/bootstrap-copies-changed-match-toolchain.test.ts:45](https://github.com/a11ign/a11ign/blob/b358cd19ffece5729092f50dee069fd7ad3f6a57/packages/guards/src/bootstrap-copies-changed-match-toolchain.test.ts#L45), [packages/guards/src/bootstrap-copies-changed-match-toolchain.test.ts:46](https://github.com/a11ign/a11ign/blob/b358cd19ffece5729092f50dee069fd7ad3f6a57/packages/guards/src/bootstrap-copies-changed-match-toolchain.test.ts#L46), [packages/guards/src/bootstrap-copies-changed-match-toolchain.test.ts:160](https://github.com/a11ign/a11ign/blob/b358cd19ffece5729092f50dee069fd7ad3f6a57/packages/guards/src/bootstrap-copies-changed-match-toolchain.test.ts#L160) and 28 more
- test-asserts-name lib (5): [packages/guards/src/bootstrap-copies-changed-match-toolchain.test.ts:167](https://github.com/a11ign/a11ign/blob/b358cd19ffece5729092f50dee069fd7ad3f6a57/packages/guards/src/bootstrap-copies-changed-match-toolchain.test.ts#L167), [packages/guards/src/bootstrap-copies-gate-match-toolchain.test.ts:263](https://github.com/a11ign/a11ign/blob/b358cd19ffece5729092f50dee069fd7ad3f6a57/packages/guards/src/bootstrap-copies-gate-match-toolchain.test.ts#L263), [packages/guards/src/bootstrap-copies-match-toolchain.test.ts:177](https://github.com/a11ign/a11ign/blob/b358cd19ffece5729092f50dee069fd7ad3f6a57/packages/guards/src/bootstrap-copies-match-toolchain.test.ts#L177) and 2 more
- test-asserts-name lib/tree-wide-guard (3): [packages/guards/src/lab-delete.test.ts:428](https://github.com/a11ign/a11ign/blob/b358cd19ffece5729092f50dee069fd7ad3f6a57/packages/guards/src/lab-delete.test.ts#L428), [packages/guards/src/lab-delete.test.ts:434](https://github.com/a11ign/a11ign/blob/b358cd19ffece5729092f50dee069fd7ad3f6a57/packages/guards/src/lab-delete.test.ts#L434), [packages/guards/src/lab-delete.test.ts:435](https://github.com/a11ign/a11ign/blob/b358cd19ffece5729092f50dee069fd7ad3f6a57/packages/guards/src/lab-delete.test.ts#L435)
- test-asserts-name lib/walk-scope (1): [packages/guards/src/walk-scope-copy-matches-toolchain.test.ts:110](https://github.com/a11ign/a11ign/blob/b358cd19ffece5729092f50dee069fd7ad3f6a57/packages/guards/src/walk-scope-copy-matches-toolchain.test.ts#L110)
- test-asserts-name package.json (4): [packages/guards/src/bootstrap-copies-changed-match-toolchain.test.ts:161](https://github.com/a11ign/a11ign/blob/b358cd19ffece5729092f50dee069fd7ad3f6a57/packages/guards/src/bootstrap-copies-changed-match-toolchain.test.ts#L161), [packages/guards/src/bootstrap-copies-gate-match-toolchain.test.ts:258](https://github.com/a11ign/a11ign/blob/b358cd19ffece5729092f50dee069fd7ad3f6a57/packages/guards/src/bootstrap-copies-gate-match-toolchain.test.ts#L258), [packages/guards/src/bootstrap-copies-match-toolchain.test.ts:172](https://github.com/a11ign/a11ign/blob/b358cd19ffece5729092f50dee069fd7ad3f6a57/packages/guards/src/bootstrap-copies-match-toolchain.test.ts#L172) and 1 more
- test-asserts-name release (5): [packages/guards/src/layer-repository-protection.test.ts:968](https://github.com/a11ign/a11ign/blob/b358cd19ffece5729092f50dee069fd7ad3f6a57/packages/guards/src/layer-repository-protection.test.ts#L968), [packages/guards/src/layer-repository-protection.test.ts:1191](https://github.com/a11ign/a11ign/blob/b358cd19ffece5729092f50dee069fd7ad3f6a57/packages/guards/src/layer-repository-protection.test.ts#L1191), [packages/guards/src/layer-repository-protection.test.ts:1205](https://github.com/a11ign/a11ign/blob/b358cd19ffece5729092f50dee069fd7ad3f6a57/packages/guards/src/layer-repository-protection.test.ts#L1205) and 2 more
- test-asserts-name release-per-merge (10): [packages/guards/src/layer-repository-protection.test.ts:807](https://github.com/a11ign/a11ign/blob/b358cd19ffece5729092f50dee069fd7ad3f6a57/packages/guards/src/layer-repository-protection.test.ts#L807), [packages/guards/src/layer-repository-protection.test.ts:979](https://github.com/a11ign/a11ign/blob/b358cd19ffece5729092f50dee069fd7ad3f6a57/packages/guards/src/layer-repository-protection.test.ts#L979), [packages/guards/src/layer-repository-protection.test.ts:1228](https://github.com/a11ign/a11ign/blob/b358cd19ffece5729092f50dee069fd7ad3f6a57/packages/guards/src/layer-repository-protection.test.ts#L1228) and 7 more
- test-asserts-name rstest-config (2): [packages/guards/src/agent-org-src-reach.test.ts:162](https://github.com/a11ign/a11ign/blob/b358cd19ffece5729092f50dee069fd7ad3f6a57/packages/guards/src/agent-org-src-reach.test.ts#L162), [packages/guards/src/toolchain-package.test.ts:174](https://github.com/a11ign/a11ign/blob/b358cd19ffece5729092f50dee069fd7ad3f6a57/packages/guards/src/toolchain-package.test.ts#L174)
- test-asserts-name test (1): [packages/guards/src/layer-repository-protection.test.ts:1268](https://github.com/a11ign/a11ign/blob/b358cd19ffece5729092f50dee069fd7ad3f6a57/packages/guards/src/layer-repository-protection.test.ts#L1268)
- test-asserts-name x (1): [packages/guards/src/renovate-config.test.ts:98](https://github.com/a11ign/a11ign/blob/b358cd19ffece5729092f50dee069fd7ad3f6a57/packages/guards/src/renovate-config.test.ts#L98)
- tsconfig-extends tsconfig.base.json (1): [tsconfig.base.json:10](https://github.com/a11ign/a11ign/blob/b358cd19ffece5729092f50dee069fd7ad3f6a57/tsconfig.base.json#L10)
- verdict-line verdict-reporter (3): [packages/guards/src/mutation-check.ts:117](https://github.com/a11ign/a11ign/blob/b358cd19ffece5729092f50dee069fd7ad3f6a57/packages/guards/src/mutation-check.ts#L117), [packages/guards/src/mutation-check.ts:216](https://github.com/a11ign/a11ign/blob/b358cd19ffece5729092f50dee069fd7ad3f6a57/packages/guards/src/mutation-check.ts#L216), [scripts/verify.ts:276](https://github.com/a11ign/a11ign/blob/b358cd19ffece5729092f50dee069fd7ad3f6a57/scripts/verify.ts#L276)

### a11ign/a11ign.github.io

4 executed, 0 in documents, 10 historical, 0 in test fixtures.

- config-text (1): [.github/tests/merge-flow.test.sh:336](https://github.com/a11ign/a11ign.github.io/blob/76040ca49d5d4449a164e05d8565ea576fba0dc2/.github/tests/merge-flow.test.sh#L336)
- generated-file (2): [.github/dependabot.yml:1](https://github.com/a11ign/a11ign.github.io/blob/76040ca49d5d4449a164e05d8565ea576fba0dc2/.github/dependabot.yml#L1), [.github/workflows/dependabot-auto.yml:1](https://github.com/a11ign/a11ign.github.io/blob/76040ca49d5d4449a164e05d8565ea576fba0dc2/.github/workflows/dependabot-auto.yml#L1)
- npx dependabot-config (1): [.github/workflows/checks.yml:43](https://github.com/a11ign/a11ign.github.io/blob/76040ca49d5d4449a164e05d8565ea576fba0dc2/.github/workflows/checks.yml#L43)

### a11ign/announcement-emulator

10 executed, 3 in documents, 4 historical, 0 in test fixtures.

- generated-file (2): [.github/dependabot.yml:1](https://github.com/a11ign/announcement-emulator/blob/30a1d62143ab04e17db122c22535b673e2579939/.github/dependabot.yml#L1), [.github/workflows/dependabot-auto.yml:1](https://github.com/a11ign/announcement-emulator/blob/30a1d62143ab04e17db122c22535b673e2579939/.github/workflows/dependabot-auto.yml#L1)
- import rslib-presets (1): [middleware/rslib.config.ts:1](https://github.com/a11ign/announcement-emulator/blob/30a1d62143ab04e17db122c22535b673e2579939/middleware/rslib.config.ts#L1)
- import rstest-config (1): [middleware/rstest.config.mjs:1](https://github.com/a11ign/announcement-emulator/blob/30a1d62143ab04e17db122c22535b673e2579939/middleware/rstest.config.mjs#L1)
- reusable-workflow release-per-merge (1): [.github/workflows/release.yml:79](https://github.com/a11ign/announcement-emulator/blob/30a1d62143ab04e17db122c22535b673e2579939/.github/workflows/release.yml#L79)
- test-asserts-name (1): [middleware/src/ci-shape.test.ts:794](https://github.com/a11ign/announcement-emulator/blob/30a1d62143ab04e17db122c22535b673e2579939/middleware/src/ci-shape.test.ts#L794)
- test-asserts-name release-per-merge (1): [middleware/src/release-workflow.test.ts:66](https://github.com/a11ign/announcement-emulator/blob/30a1d62143ab04e17db122c22535b673e2579939/middleware/src/release-workflow.test.ts#L66)
- tsconfig-extends tsconfig.base.json (2): [middleware/tsconfig.build.json:2](https://github.com/a11ign/announcement-emulator/blob/30a1d62143ab04e17db122c22535b673e2579939/middleware/tsconfig.build.json#L2), [middleware/tsconfig.json:2](https://github.com/a11ign/announcement-emulator/blob/30a1d62143ab04e17db122c22535b673e2579939/middleware/tsconfig.json#L2)
- workflow-command dependabot-config (1): [.github/workflows/ci.yml:45](https://github.com/a11ign/announcement-emulator/blob/30a1d62143ab04e17db122c22535b673e2579939/.github/workflows/ci.yml#L45)

### a11ign/control

30 executed, 3 in documents, 27 historical, 1 in test fixtures.

- generated-file (2): [.github/dependabot.yml:1](https://github.com/a11ign/control/blob/472de2287e473b369c057052d44982ff5b4130cf/.github/dependabot.yml#L1), [.github/workflows/dependabot-auto.yml:1](https://github.com/a11ign/control/blob/472de2287e473b369c057052d44982ff5b4130cf/.github/workflows/dependabot-auto.yml#L1)
- import dependabot-config (1): [scripts/dependabot-config.test.ts:15](https://github.com/a11ign/control/blob/472de2287e473b369c057052d44982ff5b4130cf/scripts/dependabot-config.test.ts#L15)
- import dependabot-frozen (1): [scripts/dependabot-config.test.ts:16](https://github.com/a11ign/control/blob/472de2287e473b369c057052d44982ff5b4130cf/scripts/dependabot-config.test.ts#L16)
- import layout-check (1): [scripts/package-manifest.test.ts:16](https://github.com/a11ign/control/blob/472de2287e473b369c057052d44982ff5b4130cf/scripts/package-manifest.test.ts#L16)
- import lib/git-sandbox (3): [src/lab-reset-removal.test.ts:30](https://github.com/a11ign/control/blob/472de2287e473b369c057052d44982ff5b4130cf/src/lab-reset-removal.test.ts#L30), [src/lab-reset-removal.test.ts:31](https://github.com/a11ign/control/blob/472de2287e473b369c057052d44982ff5b4130cf/src/lab-reset-removal.test.ts#L31), [src/layer-checkouts.test.ts:22](https://github.com/a11ign/control/blob/472de2287e473b369c057052d44982ff5b4130cf/src/layer-checkouts.test.ts#L22)
- import lib/local-import-closure (1): [src/control-owned/lab-job.test.ts:17](https://github.com/a11ign/control/blob/472de2287e473b369c057052d44982ff5b4130cf/src/control-owned/lab-job.test.ts#L17)
- import lib/tree-wide-guard (1): [src/control-owned/protocol-guard.test.ts:15](https://github.com/a11ign/control/blob/472de2287e473b369c057052d44982ff5b4130cf/src/control-owned/protocol-guard.test.ts#L15)
- import mjs-ratchet (1): [scripts/mjs-ratchet.test.ts:20](https://github.com/a11ign/control/blob/472de2287e473b369c057052d44982ff5b4130cf/scripts/mjs-ratchet.test.ts#L20)
- import rstest-config (1): [scripts/rstest/rstest.config.ts:13](https://github.com/a11ign/control/blob/472de2287e473b369c057052d44982ff5b4130cf/scripts/rstest/rstest.config.ts#L13)
- npm-script layout-check (1): [package.json:61](https://github.com/a11ign/control/blob/472de2287e473b369c057052d44982ff5b4130cf/package.json#L61)
- reusable-workflow changeset-required (1): [.github/workflows/ci.yml:45](https://github.com/a11ign/control/blob/472de2287e473b369c057052d44982ff5b4130cf/.github/workflows/ci.yml#L45)
- reusable-workflow release-per-merge (1): [.github/workflows/release.yml:39](https://github.com/a11ign/control/blob/472de2287e473b369c057052d44982ff5b4130cf/.github/workflows/release.yml#L39)
- subpath node-test-shim (1): [scripts/check/node-test-rule.ts:223](https://github.com/a11ign/control/blob/472de2287e473b369c057052d44982ff5b4130cf/scripts/check/node-test-rule.ts#L223)
- test-asserts-name (10): [scripts/auto-arm-octo-sts.test.ts:311](https://github.com/a11ign/control/blob/472de2287e473b369c057052d44982ff5b4130cf/scripts/auto-arm-octo-sts.test.ts#L311), [scripts/ci-composition.test.ts:23](https://github.com/a11ign/control/blob/472de2287e473b369c057052d44982ff5b4130cf/scripts/ci-composition.test.ts#L23), [scripts/ci-composition.test.ts:25](https://github.com/a11ign/control/blob/472de2287e473b369c057052d44982ff5b4130cf/scripts/ci-composition.test.ts#L25) and 7 more
- test-asserts-name changeset-required (1): [scripts/ci-composition.test.ts:68](https://github.com/a11ign/control/blob/472de2287e473b369c057052d44982ff5b4130cf/scripts/ci-composition.test.ts#L68)
- test-asserts-name dependabot-frozen (1): [scripts/dependabot-config.test.ts:33](https://github.com/a11ign/control/blob/472de2287e473b369c057052d44982ff5b4130cf/scripts/dependabot-config.test.ts#L33)
- test-asserts-name node-test-shim (1): [scripts/check/node-test-rule.test.ts:20](https://github.com/a11ign/control/blob/472de2287e473b369c057052d44982ff5b4130cf/scripts/check/node-test-rule.test.ts#L20)
- test-asserts-name release-per-merge (1): [scripts/release-workflow.test.ts:11](https://github.com/a11ign/control/blob/472de2287e473b369c057052d44982ff5b4130cf/scripts/release-workflow.test.ts#L11)

### a11ign/documents

15 executed, 1 in documents, 7 historical, 0 in test fixtures.

- generated-file (2): [.github/dependabot.yml:1](https://github.com/a11ign/documents/blob/49043105e6890195af53382de1ab2f2aaf2516bb/.github/dependabot.yml#L1), [.github/workflows/dependabot-auto.yml:1](https://github.com/a11ign/documents/blob/49043105e6890195af53382de1ab2f2aaf2516bb/.github/workflows/dependabot-auto.yml#L1)
- import dependabot-config (1): [scripts/dependabot-config.test.ts:9](https://github.com/a11ign/documents/blob/49043105e6890195af53382de1ab2f2aaf2516bb/scripts/dependabot-config.test.ts#L9)
- import mjs-ratchet (1): [src/mjs-ratchet.test.ts:20](https://github.com/a11ign/documents/blob/49043105e6890195af53382de1ab2f2aaf2516bb/src/mjs-ratchet.test.ts#L20)
- import rslib-presets (1): [rslib.config.ts:5](https://github.com/a11ign/documents/blob/49043105e6890195af53382de1ab2f2aaf2516bb/rslib.config.ts#L5)
- import rstest-config (1): [rstest.config.ts:2](https://github.com/a11ign/documents/blob/49043105e6890195af53382de1ab2f2aaf2516bb/rstest.config.ts#L2)
- npm-script layout-check (1): [package.json:30](https://github.com/a11ign/documents/blob/49043105e6890195af53382de1ab2f2aaf2516bb/package.json#L30)
- reusable-workflow changeset-required (1): [.github/workflows/ci.yml:39](https://github.com/a11ign/documents/blob/49043105e6890195af53382de1ab2f2aaf2516bb/.github/workflows/ci.yml#L39)
- reusable-workflow release-per-merge (1): [.github/workflows/release.yml:40](https://github.com/a11ign/documents/blob/49043105e6890195af53382de1ab2f2aaf2516bb/.github/workflows/release.yml#L40)
- test-asserts-name (1): [scripts/auto-arm-octo-sts.test.ts:341](https://github.com/a11ign/documents/blob/49043105e6890195af53382de1ab2f2aaf2516bb/scripts/auto-arm-octo-sts.test.ts#L341)
- test-asserts-name release-per-merge (2): [scripts/release-workflow.test.ts:14](https://github.com/a11ign/documents/blob/49043105e6890195af53382de1ab2f2aaf2516bb/scripts/release-workflow.test.ts#L14), [scripts/release-workflow.test.ts:99](https://github.com/a11ign/documents/blob/49043105e6890195af53382de1ab2f2aaf2516bb/scripts/release-workflow.test.ts#L99)
- tsconfig-extends tsconfig.base.json (2): [tsconfig.build.json:3](https://github.com/a11ign/documents/blob/49043105e6890195af53382de1ab2f2aaf2516bb/tsconfig.build.json#L3), [tsconfig.json:6](https://github.com/a11ign/documents/blob/49043105e6890195af53382de1ab2f2aaf2516bb/tsconfig.json#L6)
- workflow-command layout-check (1): [.github/workflows/ci.yml:122](https://github.com/a11ign/documents/blob/49043105e6890195af53382de1ab2f2aaf2516bb/.github/workflows/ci.yml#L122)

### a11ign/lab

112 executed, 3 in documents, 72 historical, 0 in test fixtures.

- dist-path dependabot-config (2): [.github/workflows/ci.yml:114](https://github.com/a11ign/lab/blob/4996bb29823354a4c3a4d1234934509810fe98aa/.github/workflows/ci.yml#L114), [src/packaging/ci-composition.test.ts:214](https://github.com/a11ign/lab/blob/4996bb29823354a4c3a4d1234934509810fe98aa/src/packaging/ci-composition.test.ts#L214)
- dist-path layout-check (4): [.github/workflows/ci.yml:109](https://github.com/a11ign/lab/blob/4996bb29823354a4c3a4d1234934509810fe98aa/.github/workflows/ci.yml#L109), [src/packaging/ci-composition.test.ts:205](https://github.com/a11ign/lab/blob/4996bb29823354a4c3a4d1234934509810fe98aa/src/packaging/ci-composition.test.ts#L205), [src/packaging/ci-composition.test.ts:216](https://github.com/a11ign/lab/blob/4996bb29823354a4c3a4d1234934509810fe98aa/src/packaging/ci-composition.test.ts#L216) and 1 more
- dist-path lib/test-memory-cap (1): [src/packaging/pre-push-hook-scope.test.ts:88](https://github.com/a11ign/lab/blob/4996bb29823354a4c3a4d1234934509810fe98aa/src/packaging/pre-push-hook-scope.test.ts#L88)
- generated-file (2): [.github/dependabot.yml:1](https://github.com/a11ign/lab/blob/4996bb29823354a4c3a4d1234934509810fe98aa/.github/dependabot.yml#L1), [.github/workflows/dependabot-auto.yml:1](https://github.com/a11ign/lab/blob/4996bb29823354a4c3a4d1234934509810fe98aa/.github/workflows/dependabot-auto.yml#L1)
- import layout-check (1): [src/packaging/ci-composition.test.ts:5](https://github.com/a11ign/lab/blob/4996bb29823354a4c3a4d1234934509810fe98aa/src/packaging/ci-composition.test.ts#L5)
- import lib/fixture-symbols (1): [src/packaging/fixture-absence-guard.test.ts:35](https://github.com/a11ign/lab/blob/4996bb29823354a4c3a4d1234934509810fe98aa/src/packaging/fixture-absence-guard.test.ts#L35)
- import lib/git-sandbox (17): [scripts/check-rehearsal-currency.ts:20](https://github.com/a11ign/lab/blob/4996bb29823354a4c3a4d1234934509810fe98aa/scripts/check-rehearsal-currency.ts#L20), [scripts/claim-excludes-recompute.ts:38](https://github.com/a11ign/lab/blob/4996bb29823354a4c3a4d1234934509810fe98aa/scripts/claim-excludes-recompute.ts#L38), [scripts/evidence-check.ts:38](https://github.com/a11ign/lab/blob/4996bb29823354a4c3a4d1234934509810fe98aa/scripts/evidence-check.ts#L38) and 14 more
- import lib/local-import-closure (2): [src/packaging/local-import-closure.test.ts:35](https://github.com/a11ign/lab/blob/4996bb29823354a4c3a4d1234934509810fe98aa/src/packaging/local-import-closure.test.ts#L35), [src/packaging/sandbox-exhaustion.test.ts:42](https://github.com/a11ign/lab/blob/4996bb29823354a4c3a4d1234934509810fe98aa/src/packaging/sandbox-exhaustion.test.ts#L42)
- import lib/npm-cli-executable (5): [scripts/collect-promotion.ts:32](https://github.com/a11ign/lab/blob/4996bb29823354a4c3a4d1234934509810fe98aa/scripts/collect-promotion.ts#L32), [scripts/compare-layers.ts:34](https://github.com/a11ign/lab/blob/4996bb29823354a4c3a4d1234934509810fe98aa/scripts/compare-layers.ts#L34), [scripts/retrain-pipeline.ts:30](https://github.com/a11ign/lab/blob/4996bb29823354a4c3a4d1234934509810fe98aa/scripts/retrain-pipeline.ts#L30) and 2 more
- import lib/sandbox-exhaustion (2): [src/packaging/sandbox-exhaustion.test.ts:41](https://github.com/a11ign/lab/blob/4996bb29823354a4c3a4d1234934509810fe98aa/src/packaging/sandbox-exhaustion.test.ts#L41), [src/packaging/trunk-revert-guard-exhaustion.test.ts:37](https://github.com/a11ign/lab/blob/4996bb29823354a4c3a4d1234934509810fe98aa/src/packaging/trunk-revert-guard-exhaustion.test.ts#L37)
- import lib/source-text (21): [src/core-root.test.ts:16](https://github.com/a11ign/lab/blob/4996bb29823354a4c3a4d1234934509810fe98aa/src/core-root.test.ts#L16), [src/dataset-paths.test.ts:42](https://github.com/a11ign/lab/blob/4996bb29823354a4c3a4d1234934509810fe98aa/src/dataset-paths.test.ts#L42), [src/gates/corpus-readers-are-guarded.test.ts:63](https://github.com/a11ign/lab/blob/4996bb29823354a4c3a4d1234934509810fe98aa/src/gates/corpus-readers-are-guarded.test.ts#L63) and 18 more
- import lib/tree-wide-guard (22): [src/gates/inventory-is-control-plane-only.test.ts:5](https://github.com/a11ign/lab/blob/4996bb29823354a4c3a4d1234934509810fe98aa/src/gates/inventory-is-control-plane-only.test.ts#L5), [src/gates/verdict-adoption.test.ts:7](https://github.com/a11ign/lab/blob/4996bb29823354a4c3a4d1234934509810fe98aa/src/gates/verdict-adoption.test.ts#L7), [src/packaging/agent-org-gone.test.ts:13](https://github.com/a11ign/lab/blob/4996bb29823354a4c3a4d1234934509810fe98aa/src/packaging/agent-org-gone.test.ts#L13) and 19 more
- import lib/walk-scope-discovery (1): [src/packaging/declared-walk-scope.test.ts:40](https://github.com/a11ign/lab/blob/4996bb29823354a4c3a4d1234934509810fe98aa/src/packaging/declared-walk-scope.test.ts#L40)
- import merge-child-coverage (2): [src/packaging/rstest-child-coverage.test.ts:18](https://github.com/a11ign/lab/blob/4996bb29823354a4c3a4d1234934509810fe98aa/src/packaging/rstest-child-coverage.test.ts#L18), [src/packaging/rstest-child-coverage.test.ts:19](https://github.com/a11ign/lab/blob/4996bb29823354a4c3a4d1234934509810fe98aa/src/packaging/rstest-child-coverage.test.ts#L19)
- import mjs-ratchet (1): [src/packaging/mjs-ratchet.test.ts:7](https://github.com/a11ign/lab/blob/4996bb29823354a4c3a4d1234934509810fe98aa/src/packaging/mjs-ratchet.test.ts#L7)
- import node-test-shim (1): [src/packaging/node-test-shim-options.test.ts:17](https://github.com/a11ign/lab/blob/4996bb29823354a4c3a4d1234934509810fe98aa/src/packaging/node-test-shim-options.test.ts#L17)
- import rstest-config (1): [scripts/rstest/rstest.config.ts:11](https://github.com/a11ign/lab/blob/4996bb29823354a4c3a4d1234934509810fe98aa/scripts/rstest/rstest.config.ts#L11)
- import verdict-reporter (1): [src/packaging/test-verdict-line.test.ts:34](https://github.com/a11ign/lab/blob/4996bb29823354a4c3a4d1234934509810fe98aa/src/packaging/test-verdict-line.test.ts#L34)
- npm-install (1): [.github/workflows/ci.yml:108](https://github.com/a11ign/lab/blob/4996bb29823354a4c3a4d1234934509810fe98aa/.github/workflows/ci.yml#L108)
- npm-script layout-check (1): [package.json:14](https://github.com/a11ign/lab/blob/4996bb29823354a4c3a4d1234934509810fe98aa/package.json#L14)
- reusable-workflow changeset-required (1): [.github/workflows/ci.yml:81](https://github.com/a11ign/lab/blob/4996bb29823354a4c3a4d1234934509810fe98aa/.github/workflows/ci.yml#L81)
- reusable-workflow release-per-merge (1): [.github/workflows/release.yml:82](https://github.com/a11ign/lab/blob/4996bb29823354a4c3a4d1234934509810fe98aa/.github/workflows/release.yml#L82)
- test-asserts-name (6): [src/packaging/auto-arm-octo-sts.test.ts:310](https://github.com/a11ign/lab/blob/4996bb29823354a4c3a4d1234934509810fe98aa/src/packaging/auto-arm-octo-sts.test.ts#L310), [src/packaging/ci-composition.test.ts:204](https://github.com/a11ign/lab/blob/4996bb29823354a4c3a4d1234934509810fe98aa/src/packaging/ci-composition.test.ts#L204), [src/packaging/ci-composition.test.ts:226](https://github.com/a11ign/lab/blob/4996bb29823354a4c3a4d1234934509810fe98aa/src/packaging/ci-composition.test.ts#L226) and 3 more
- test-asserts-name lib/fixture-symbols (1): [src/packaging/fixture-absence-guard.test.ts:215](https://github.com/a11ign/lab/blob/4996bb29823354a4c3a4d1234934509810fe98aa/src/packaging/fixture-absence-guard.test.ts#L215)
- test-asserts-name lib/git-sandbox (2): [src/packaging/git-spawn-classification.test.ts:90](https://github.com/a11ign/lab/blob/4996bb29823354a4c3a4d1234934509810fe98aa/src/packaging/git-spawn-classification.test.ts#L90), [src/packaging/git-spawn-classification.test.ts:336](https://github.com/a11ign/lab/blob/4996bb29823354a4c3a4d1234934509810fe98aa/src/packaging/git-spawn-classification.test.ts#L336)
- test-asserts-name lib/sandbox-exhaustion (1): [src/packaging/sandbox-exhaustion.test.ts:52](https://github.com/a11ign/lab/blob/4996bb29823354a4c3a4d1234934509810fe98aa/src/packaging/sandbox-exhaustion.test.ts#L52)
- test-asserts-name lib/source-text (1): [src/packaging/prose-satisfiable-guards.test.ts:130](https://github.com/a11ign/lab/blob/4996bb29823354a4c3a4d1234934509810fe98aa/src/packaging/prose-satisfiable-guards.test.ts#L130)
- test-asserts-name lib/tree-wide-guard (1): [src/packaging/tree-wide-guard-walk.test.ts:74](https://github.com/a11ign/lab/blob/4996bb29823354a4c3a4d1234934509810fe98aa/src/packaging/tree-wide-guard-walk.test.ts#L74)
- test-asserts-name node-test-shim (2): [src/packaging/skip-reason-guard.test.ts:63](https://github.com/a11ign/lab/blob/4996bb29823354a4c3a4d1234934509810fe98aa/src/packaging/skip-reason-guard.test.ts#L63), [src/packaging/skip-reason-guard.test.ts:266](https://github.com/a11ign/lab/blob/4996bb29823354a4c3a4d1234934509810fe98aa/src/packaging/skip-reason-guard.test.ts#L266)
- test-asserts-name release-per-merge (2): [src/packaging/manifest-repository-check.test.ts:89](https://github.com/a11ign/lab/blob/4996bb29823354a4c3a4d1234934509810fe98aa/src/packaging/manifest-repository-check.test.ts#L89), [src/packaging/release-workflow.test.ts:16](https://github.com/a11ign/lab/blob/4996bb29823354a4c3a4d1234934509810fe98aa/src/packaging/release-workflow.test.ts#L16)
- verdict-line verdict-reporter (1): [src/gates/verdict.ts:73](https://github.com/a11ign/lab/blob/4996bb29823354a4c3a4d1234934509810fe98aa/src/gates/verdict.ts#L73)
- workflow-command (4): [.github/workflows/capture-check.yml:56](https://github.com/a11ign/lab/blob/4996bb29823354a4c3a4d1234934509810fe98aa/.github/workflows/capture-check.yml#L56), [.github/workflows/ci.yml:103](https://github.com/a11ign/lab/blob/4996bb29823354a4c3a4d1234934509810fe98aa/.github/workflows/ci.yml#L103), [.github/workflows/ci.yml:179](https://github.com/a11ign/lab/blob/4996bb29823354a4c3a4d1234934509810fe98aa/.github/workflows/ci.yml#L179) and 1 more

### a11ign/nvda-speech-stream

5 executed, 0 in documents, 1 historical, 0 in test fixtures.

- generated-file (2): [.github/dependabot.yml:1](https://github.com/a11ign/nvda-speech-stream/blob/c7348f1bd4741fb65ec814d83c55a7da6863f0af/.github/dependabot.yml#L1), [.github/workflows/dependabot-auto.yml:1](https://github.com/a11ign/nvda-speech-stream/blob/c7348f1bd4741fb65ec814d83c55a7da6863f0af/.github/workflows/dependabot-auto.yml#L1)
- import rstest-config (1): [rstest.config.ts:1](https://github.com/a11ign/nvda-speech-stream/blob/c7348f1bd4741fb65ec814d83c55a7da6863f0af/rstest.config.ts#L1)
- tsconfig-extends tsconfig.base.json (1): [tsconfig.json:3](https://github.com/a11ign/nvda-speech-stream/blob/c7348f1bd4741fb65ec814d83c55a7da6863f0af/tsconfig.json#L3)
- workflow-command dependabot-config (1): [.github/workflows/ci.yml:45](https://github.com/a11ign/nvda-speech-stream/blob/c7348f1bd4741fb65ec814d83c55a7da6863f0af/.github/workflows/ci.yml#L45)

### a11ign/screenreader-fleet

27 executed, 1 in documents, 34 historical, 0 in test fixtures.

- generated-file (2): [.github/dependabot.yml:1](https://github.com/a11ign/screenreader-fleet/blob/63aeb8cff18e8e62eabc38acd6ca3590d75f9e9e/.github/dependabot.yml#L1), [.github/workflows/dependabot-auto.yml:1](https://github.com/a11ign/screenreader-fleet/blob/63aeb8cff18e8e62eabc38acd6ca3590d75f9e9e/.github/workflows/dependabot-auto.yml#L1)
- import dependabot-config (1): [scripts/dependabot-config.test.ts:10](https://github.com/a11ign/screenreader-fleet/blob/63aeb8cff18e8e62eabc38acd6ca3590d75f9e9e/scripts/dependabot-config.test.ts#L10)
- import entries (1): [src/built-package.test.ts:19](https://github.com/a11ign/screenreader-fleet/blob/63aeb8cff18e8e62eabc38acd6ca3590d75f9e9e/src/built-package.test.ts#L19)
- import lib/cli-flags (1): [src/fleet-env.test.ts:30](https://github.com/a11ign/screenreader-fleet/blob/63aeb8cff18e8e62eabc38acd6ca3590d75f9e9e/src/fleet-env.test.ts#L30)
- import lib/git-env (1): [src/git-safe-env.test.ts:19](https://github.com/a11ign/screenreader-fleet/blob/63aeb8cff18e8e62eabc38acd6ca3590d75f9e9e/src/git-safe-env.test.ts#L19)
- import lib/npm-cli-executable (1): [src/npm-cli-executable.test.ts:43](https://github.com/a11ign/screenreader-fleet/blob/63aeb8cff18e8e62eabc38acd6ca3590d75f9e9e/src/npm-cli-executable.test.ts#L43)
- import mjs-ratchet (1): [src/mjs-ratchet.test.ts:13](https://github.com/a11ign/screenreader-fleet/blob/63aeb8cff18e8e62eabc38acd6ca3590d75f9e9e/src/mjs-ratchet.test.ts#L13)
- import rslib-presets (1): [rslib.config.ts:3](https://github.com/a11ign/screenreader-fleet/blob/63aeb8cff18e8e62eabc38acd6ca3590d75f9e9e/rslib.config.ts#L3)
- import rstest-config (1): [rstest.config.ts:1](https://github.com/a11ign/screenreader-fleet/blob/63aeb8cff18e8e62eabc38acd6ca3590d75f9e9e/rstest.config.ts#L1)
- reusable-workflow changeset-required (1): [.github/workflows/ci.yml:36](https://github.com/a11ign/screenreader-fleet/blob/63aeb8cff18e8e62eabc38acd6ca3590d75f9e9e/.github/workflows/ci.yml#L36)
- reusable-workflow release-per-merge (1): [.github/workflows/release.yml:41](https://github.com/a11ign/screenreader-fleet/blob/63aeb8cff18e8e62eabc38acd6ca3590d75f9e9e/.github/workflows/release.yml#L41)
- test-asserts-name (9): [src/contract-packages-are-peers.test.ts:78](https://github.com/a11ign/screenreader-fleet/blob/63aeb8cff18e8e62eabc38acd6ca3590d75f9e9e/src/contract-packages-are-peers.test.ts#L78), [src/contract-packages-are-peers.test.ts:119](https://github.com/a11ign/screenreader-fleet/blob/63aeb8cff18e8e62eabc38acd6ca3590d75f9e9e/src/contract-packages-are-peers.test.ts#L119), [src/engines-floor.test.ts:72](https://github.com/a11ign/screenreader-fleet/blob/63aeb8cff18e8e62eabc38acd6ca3590d75f9e9e/src/engines-floor.test.ts#L72) and 6 more
- test-asserts-name lib/cli-flags (3): [src/fleet-env.test.ts:117](https://github.com/a11ign/screenreader-fleet/blob/63aeb8cff18e8e62eabc38acd6ca3590d75f9e9e/src/fleet-env.test.ts#L117), [src/fleet-env.test.ts:215](https://github.com/a11ign/screenreader-fleet/blob/63aeb8cff18e8e62eabc38acd6ca3590d75f9e9e/src/fleet-env.test.ts#L215), [src/production-closure.test.ts:117](https://github.com/a11ign/screenreader-fleet/blob/63aeb8cff18e8e62eabc38acd6ca3590d75f9e9e/src/production-closure.test.ts#L117)
- test-asserts-name release-per-merge (1): [scripts/release-workflow.test.ts:14](https://github.com/a11ign/screenreader-fleet/blob/63aeb8cff18e8e62eabc38acd6ca3590d75f9e9e/scripts/release-workflow.test.ts#L14)
- tsconfig-extends tsconfig.base.json (1): [tsconfig.build.json:5](https://github.com/a11ign/screenreader-fleet/blob/63aeb8cff18e8e62eabc38acd6ca3590d75f9e9e/tsconfig.build.json#L5)
- workflow-command layout-check (1): [.github/workflows/ci.yml:56](https://github.com/a11ign/screenreader-fleet/blob/63aeb8cff18e8e62eabc38acd6ca3590d75f9e9e/.github/workflows/ci.yml#L56)

### a11ign/screenreader-worker

22 executed, 0 in documents, 12 historical, 0 in test fixtures.

- dist-path layout-check (1): [.github/workflows/ci.yml:59](https://github.com/a11ign/screenreader-worker/blob/df29ace6d6b4147b518855ff8bc1af5fafc762f4/.github/workflows/ci.yml#L59)
- generated-file (2): [.github/dependabot.yml:1](https://github.com/a11ign/screenreader-worker/blob/df29ace6d6b4147b518855ff8bc1af5fafc762f4/.github/dependabot.yml#L1), [.github/workflows/dependabot-auto.yml:1](https://github.com/a11ign/screenreader-worker/blob/df29ace6d6b4147b518855ff8bc1af5fafc762f4/.github/workflows/dependabot-auto.yml#L1)
- import dependabot-config (1): [scripts/dependabot-config.test.ts:4](https://github.com/a11ign/screenreader-worker/blob/df29ace6d6b4147b518855ff8bc1af5fafc762f4/scripts/dependabot-config.test.ts#L4)
- import lib/source-text (8): [src/activation-delta-own-context.test.ts:15](https://github.com/a11ign/screenreader-worker/blob/df29ace6d6b4147b518855ff8bc1af5fafc762f4/src/activation-delta-own-context.test.ts#L15), [src/capture-auth-diag-mark.test.ts:11](https://github.com/a11ign/screenreader-worker/blob/df29ace6d6b4147b518855ff8bc1af5fafc762f4/src/capture-auth-diag-mark.test.ts#L11), [src/capture-faults.test.ts:13](https://github.com/a11ign/screenreader-worker/blob/df29ace6d6b4147b518855ff8bc1af5fafc762f4/src/capture-faults.test.ts#L13) and 5 more
- import mjs-ratchet (1): [src/mjs-ratchet.test.ts:15](https://github.com/a11ign/screenreader-worker/blob/df29ace6d6b4147b518855ff8bc1af5fafc762f4/src/mjs-ratchet.test.ts#L15)
- import rslib-presets (1): [rslib.config.ts:3](https://github.com/a11ign/screenreader-worker/blob/df29ace6d6b4147b518855ff8bc1af5fafc762f4/rslib.config.ts#L3)
- import rstest-config (1): [rstest.config.ts:4](https://github.com/a11ign/screenreader-worker/blob/df29ace6d6b4147b518855ff8bc1af5fafc762f4/rstest.config.ts#L4)
- reusable-workflow changeset-required (1): [.github/workflows/ci.yml:40](https://github.com/a11ign/screenreader-worker/blob/df29ace6d6b4147b518855ff8bc1af5fafc762f4/.github/workflows/ci.yml#L40)
- reusable-workflow release-per-merge (1): [.github/workflows/release.yml:44](https://github.com/a11ign/screenreader-worker/blob/df29ace6d6b4147b518855ff8bc1af5fafc762f4/.github/workflows/release.yml#L44)
- test-asserts-name (2): [scripts/auto-arm-octo-sts.test.ts:305](https://github.com/a11ign/screenreader-worker/blob/df29ace6d6b4147b518855ff8bc1af5fafc762f4/scripts/auto-arm-octo-sts.test.ts#L305), [scripts/built-package.test.ts:61](https://github.com/a11ign/screenreader-worker/blob/df29ace6d6b4147b518855ff8bc1af5fafc762f4/scripts/built-package.test.ts#L61)
- test-asserts-name release-per-merge (2): [scripts/release-workflow.test.ts:21](https://github.com/a11ign/screenreader-worker/blob/df29ace6d6b4147b518855ff8bc1af5fafc762f4/scripts/release-workflow.test.ts#L21), [scripts/release-workflow.test.ts:101](https://github.com/a11ign/screenreader-worker/blob/df29ace6d6b4147b518855ff8bc1af5fafc762f4/scripts/release-workflow.test.ts#L101)
- tsconfig-extends tsconfig.base.json (1): [tsconfig.build.json:4](https://github.com/a11ign/screenreader-worker/blob/df29ace6d6b4147b518855ff8bc1af5fafc762f4/tsconfig.build.json#L4)

### hey-proxie/atomaut

139 executed, 7 in documents, 110 historical, 0 in test fixtures.

- environment-variable TOOLCHAIN_ALLOW_FOREIGN_RESOLUTION (1): [src/lib/worktree-resolution.ts:30](https://github.com/hey-proxie/atomaut/blob/826437cdd8cd0b411f3e2b5e9c7cc483432a4bee/src/lib/worktree-resolution.ts#L30)
- generated-file (2): [.github/dependabot.yml:1](https://github.com/hey-proxie/atomaut/blob/826437cdd8cd0b411f3e2b5e9c7cc483432a4bee/.github/dependabot.yml#L1), [.github/workflows/dependabot-auto.yml:1](https://github.com/hey-proxie/atomaut/blob/826437cdd8cd0b411f3e2b5e9c7cc483432a4bee/.github/workflows/dependabot-auto.yml#L1)
- import dependabot-config (1): [src/packaging/dependabot-config.test.ts:12](https://github.com/hey-proxie/atomaut/blob/826437cdd8cd0b411f3e2b5e9c7cc483432a4bee/src/packaging/dependabot-config.test.ts#L12)
- import layout-check (2): [src/project/layout-check-program.ts:10](https://github.com/hey-proxie/atomaut/blob/826437cdd8cd0b411f3e2b5e9c7cc483432a4bee/src/project/layout-check-program.ts#L10), [src/project/layout-check.test.ts:6](https://github.com/hey-proxie/atomaut/blob/826437cdd8cd0b411f3e2b5e9c7cc483432a4bee/src/project/layout-check.test.ts#L6)
- import lib/ci-changed (1): [src/lib/walk-scope.ts:102](https://github.com/hey-proxie/atomaut/blob/826437cdd8cd0b411f3e2b5e9c7cc483432a4bee/src/lib/walk-scope.ts#L102)
- import lib/fixture-symbols (2): [src/packaging/row-reachability/region-walk.e2e.test.ts:10](https://github.com/hey-proxie/atomaut/blob/826437cdd8cd0b411f3e2b5e9c7cc483432a4bee/src/packaging/row-reachability/region-walk.e2e.test.ts#L10), [src/row-reachability/origin-reads.e2e.test.ts:6](https://github.com/hey-proxie/atomaut/blob/826437cdd8cd0b411f3e2b5e9c7cc483432a4bee/src/row-reachability/origin-reads.e2e.test.ts#L6)
- import lib/git-env (1): [src/packaging/gh-calls/gh-call-inventory.e2e.test.ts:10](https://github.com/hey-proxie/atomaut/blob/826437cdd8cd0b411f3e2b5e9c7cc483432a4bee/src/packaging/gh-calls/gh-call-inventory.e2e.test.ts#L10)
- import lib/git-sandbox (4): [src/lib/git/git-sandbox.test.ts:20](https://github.com/hey-proxie/atomaut/blob/826437cdd8cd0b411f3e2b5e9c7cc483432a4bee/src/lib/git/git-sandbox.test.ts#L20), [src/lib/git/git-sandbox.ts:22](https://github.com/hey-proxie/atomaut/blob/826437cdd8cd0b411f3e2b5e9c7cc483432a4bee/src/lib/git/git-sandbox.ts#L22), [src/lib/git/git-sandbox.types.ts:1](https://github.com/hey-proxie/atomaut/blob/826437cdd8cd0b411f3e2b5e9c7cc483432a4bee/src/lib/git/git-sandbox.types.ts#L1) and 1 more
- import lib/product-home (1): [src/board-document/fleet-ask-section.ts:4](https://github.com/hey-proxie/atomaut/blob/826437cdd8cd0b411f3e2b5e9c7cc483432a4bee/src/board-document/fleet-ask-section.ts#L4)
- import lib/sandbox-exhaustion (1): [src/packaging/trunk/trunk-revert-guard.e2e.test.ts:32](https://github.com/hey-proxie/atomaut/blob/826437cdd8cd0b411f3e2b5e9c7cc483432a4bee/src/packaging/trunk/trunk-revert-guard.e2e.test.ts#L32)
- import lib/source-text (8): [src/packaging/git-reads/git-reads-name-their-checkout.test.ts:19](https://github.com/hey-proxie/atomaut/blob/826437cdd8cd0b411f3e2b5e9c7cc483432a4bee/src/packaging/git-reads/git-reads-name-their-checkout.test.ts#L19), [src/packaging/git-spawn/git-spawn-classification.test.ts:77](https://github.com/hey-proxie/atomaut/blob/826437cdd8cd0b411f3e2b5e9c7cc483432a4bee/src/packaging/git-spawn/git-spawn-classification.test.ts#L77), [src/packaging/source-guards/endless-loops.test.ts:15](https://github.com/hey-proxie/atomaut/blob/826437cdd8cd0b411f3e2b5e9c7cc483432a4bee/src/packaging/source-guards/endless-loops.test.ts#L15) and 5 more
- import lib/tree-wide-guard (1): [src/packaging/carry-branch/carry-branch.test.ts:20](https://github.com/hey-proxie/atomaut/blob/826437cdd8cd0b411f3e2b5e9c7cc483432a4bee/src/packaging/carry-branch/carry-branch.test.ts#L20)
- import lib/walk-scope-declaration (1): [src/lib/walk-scope.ts:20](https://github.com/hey-proxie/atomaut/blob/826437cdd8cd0b411f3e2b5e9c7cc483432a4bee/src/lib/walk-scope.ts#L20)
- import lib/walk-scope-discovery (1): [src/lib/walk-scope.ts:102](https://github.com/hey-proxie/atomaut/blob/826437cdd8cd0b411f3e2b5e9c7cc483432a4bee/src/lib/walk-scope.ts#L102)
- import mjs-ratchet (3): [src/packaging/ratchets/mjs-ratchet.e2e.test.ts:11](https://github.com/hey-proxie/atomaut/blob/826437cdd8cd0b411f3e2b5e9c7cc483432a4bee/src/packaging/ratchets/mjs-ratchet.e2e.test.ts#L11), [src/packaging/ratchets/mjs-ratchet.test.ts:11](https://github.com/hey-proxie/atomaut/blob/826437cdd8cd0b411f3e2b5e9c7cc483432a4bee/src/packaging/ratchets/mjs-ratchet.test.ts#L11), [src/packaging/ratchets/mjs-ratchet.types.ts:1](https://github.com/hey-proxie/atomaut/blob/826437cdd8cd0b411f3e2b5e9c7cc483432a4bee/src/packaging/ratchets/mjs-ratchet.types.ts#L1)
- import rstest-config (3): [scripts/rstest/rstest.config.ts:11](https://github.com/hey-proxie/atomaut/blob/826437cdd8cd0b411f3e2b5e9c7cc483432a4bee/scripts/rstest/rstest.config.ts#L11), [src/test-host/wasm-code-gc.test.ts:10](https://github.com/hey-proxie/atomaut/blob/826437cdd8cd0b411f3e2b5e9c7cc483432a4bee/src/test-host/wasm-code-gc.test.ts#L10), [ui/rstest.config.ts:4](https://github.com/hey-proxie/atomaut/blob/826437cdd8cd0b411f3e2b5e9c7cc483432a4bee/ui/rstest.config.ts#L4)
- local-wrapper lib/git-sandbox (2): [src/lib/git/git-sandbox.ts:27](https://github.com/hey-proxie/atomaut/blob/826437cdd8cd0b411f3e2b5e9c7cc483432a4bee/src/lib/git/git-sandbox.ts#L27), [src/lib/git/git-sandbox.ts:28](https://github.com/hey-proxie/atomaut/blob/826437cdd8cd0b411f3e2b5e9c7cc483432a4bee/src/lib/git/git-sandbox.ts#L28)
- local-wrapper lib/tree-wide-guard (2): [src/lib/tree-wide-guard.ts:6](https://github.com/hey-proxie/atomaut/blob/826437cdd8cd0b411f3e2b5e9c7cc483432a4bee/src/lib/tree-wide-guard.ts#L6), [src/lib/tree-wide-guard.ts:7](https://github.com/hey-proxie/atomaut/blob/826437cdd8cd0b411f3e2b5e9c7cc483432a4bee/src/lib/tree-wide-guard.ts#L7)
- local-wrapper lib/walk-scope-declaration (1): [src/lib/walk-scope.ts:30](https://github.com/hey-proxie/atomaut/blob/826437cdd8cd0b411f3e2b5e9c7cc483432a4bee/src/lib/walk-scope.ts#L30)
- local-wrapper via src/lib/git/git-sandbox.ts (14): [src/lib/git/git-sandbox.e2e.test.ts:7](https://github.com/hey-proxie/atomaut/blob/826437cdd8cd0b411f3e2b5e9c7cc483432a4bee/src/lib/git/git-sandbox.e2e.test.ts#L7), [src/lib/git/git-sandbox.test.ts:25](https://github.com/hey-proxie/atomaut/blob/826437cdd8cd0b411f3e2b5e9c7cc483432a4bee/src/lib/git/git-sandbox.test.ts#L25), [src/packaging/acceptance-commands/acceptance-commands-fixture.e2e.test.ts:10](https://github.com/hey-proxie/atomaut/blob/826437cdd8cd0b411f3e2b5e9c7cc483432a4bee/src/packaging/acceptance-commands/acceptance-commands-fixture.e2e.test.ts#L10) and 11 more
- local-wrapper via src/lib/walk-scope.ts (7): [src/packaging/board/board-appendix-gate-record.test.ts:11](https://github.com/hey-proxie/atomaut/blob/826437cdd8cd0b411f3e2b5e9c7cc483432a4bee/src/packaging/board/board-appendix-gate-record.test.ts#L11), [src/packaging/board/board-liveness.test.ts:10](https://github.com/hey-proxie/atomaut/blob/826437cdd8cd0b411f3e2b5e9c7cc483432a4bee/src/packaging/board/board-liveness.test.ts#L10), [src/packaging/board/board-reported-data-integrity.test.ts:12](https://github.com/hey-proxie/atomaut/blob/826437cdd8cd0b411f3e2b5e9c7cc483432a4bee/src/packaging/board/board-reported-data-integrity.test.ts#L12) and 4 more
- name-in-code (5): [src/packaging/bootstrap-copies/copy-check-fixture.ts:24](https://github.com/hey-proxie/atomaut/blob/826437cdd8cd0b411f3e2b5e9c7cc483432a4bee/src/packaging/bootstrap-copies/copy-check-fixture.ts#L24), [src/packaging/tool-copy/copied-tool-fixture.ts:49](https://github.com/hey-proxie/atomaut/blob/826437cdd8cd0b411f3e2b5e9c7cc483432a4bee/src/packaging/tool-copy/copied-tool-fixture.ts#L49), [src/packaging/tool-copy/copied-tool-fixture.ts:125](https://github.com/hey-proxie/atomaut/blob/826437cdd8cd0b411f3e2b5e9c7cc483432a4bee/src/packaging/tool-copy/copied-tool-fixture.ts#L125) and 2 more
- re-export lib/git-sandbox (2): [src/lib/git/git-sandbox.ts:27](https://github.com/hey-proxie/atomaut/blob/826437cdd8cd0b411f3e2b5e9c7cc483432a4bee/src/lib/git/git-sandbox.ts#L27), [src/lib/git/git-sandbox.ts:28](https://github.com/hey-proxie/atomaut/blob/826437cdd8cd0b411f3e2b5e9c7cc483432a4bee/src/lib/git/git-sandbox.ts#L28)
- re-export lib/tree-wide-guard (2): [src/lib/tree-wide-guard.ts:6](https://github.com/hey-proxie/atomaut/blob/826437cdd8cd0b411f3e2b5e9c7cc483432a4bee/src/lib/tree-wide-guard.ts#L6), [src/lib/tree-wide-guard.ts:7](https://github.com/hey-proxie/atomaut/blob/826437cdd8cd0b411f3e2b5e9c7cc483432a4bee/src/lib/tree-wide-guard.ts#L7)
- re-export lib/walk-scope-declaration (1): [src/lib/walk-scope.ts:30](https://github.com/hey-proxie/atomaut/blob/826437cdd8cd0b411f3e2b5e9c7cc483432a4bee/src/lib/walk-scope.ts#L30)
- reusable-workflow changeset-required (1): [.github/workflows/ci.yml:404](https://github.com/hey-proxie/atomaut/blob/826437cdd8cd0b411f3e2b5e9c7cc483432a4bee/.github/workflows/ci.yml#L404)
- reusable-workflow release-per-merge (1): [.github/workflows/release.yml:95](https://github.com/hey-proxie/atomaut/blob/826437cdd8cd0b411f3e2b5e9c7cc483432a4bee/.github/workflows/release.yml#L95)
- subpath lib/git-env (1): [src/packaging/tool-copy/copied-tool-fixture.ts:155](https://github.com/hey-proxie/atomaut/blob/826437cdd8cd0b411f3e2b5e9c7cc483432a4bee/src/packaging/tool-copy/copied-tool-fixture.ts#L155)
- subpath lib/tree-wide-guard (1): [src/lib/guards/tree-wide-guard-org-side.ts:16](https://github.com/hey-proxie/atomaut/blob/826437cdd8cd0b411f3e2b5e9c7cc483432a4bee/src/lib/guards/tree-wide-guard-org-side.ts#L16)
- test-asserts-name (34): [src/packaging/ci-workflow/workflow-package-versions.test.ts:20](https://github.com/hey-proxie/atomaut/blob/826437cdd8cd0b411f3e2b5e9c7cc483432a4bee/src/packaging/ci-workflow/workflow-package-versions.test.ts#L20), [src/packaging/ci-workflow/workflow-package-versions.test.ts:25](https://github.com/hey-proxie/atomaut/blob/826437cdd8cd0b411f3e2b5e9c7cc483432a4bee/src/packaging/ci-workflow/workflow-package-versions.test.ts#L25), [src/packaging/ci-workflow/workflow-package-versions.test.ts:36](https://github.com/hey-proxie/atomaut/blob/826437cdd8cd0b411f3e2b5e9c7cc483432a4bee/src/packaging/ci-workflow/workflow-package-versions.test.ts#L36) and 31 more
- test-asserts-name changeset-required (1): [src/packaging/ci-workflow/ci-one-run-per-push.test.ts:55](https://github.com/hey-proxie/atomaut/blob/826437cdd8cd0b411f3e2b5e9c7cc483432a4bee/src/packaging/ci-workflow/ci-one-run-per-push.test.ts#L55)
- test-asserts-name lib/git-env (3): [src/packaging/git-spawn/git-spawn-classification.test.ts:184](https://github.com/hey-proxie/atomaut/blob/826437cdd8cd0b411f3e2b5e9c7cc483432a4bee/src/packaging/git-spawn/git-spawn-classification.test.ts#L184), [src/packaging/git-spawn/git-spawn-classification.test.ts:274](https://github.com/hey-proxie/atomaut/blob/826437cdd8cd0b411f3e2b5e9c7cc483432a4bee/src/packaging/git-spawn/git-spawn-classification.test.ts#L274), [src/packaging/git-spawn/git-spawn-classification.test.ts:288](https://github.com/hey-proxie/atomaut/blob/826437cdd8cd0b411f3e2b5e9c7cc483432a4bee/src/packaging/git-spawn/git-spawn-classification.test.ts#L288)
- test-asserts-name lib/git-sandbox (1): [src/packaging/git-spawn/git-spawn-classification.test.ts:296](https://github.com/hey-proxie/atomaut/blob/826437cdd8cd0b411f3e2b5e9c7cc483432a4bee/src/packaging/git-spawn/git-spawn-classification.test.ts#L296)
- test-asserts-name lib/tree-wide-guard (6): [src/lib/source-reading/blank-comments-callers.test.ts:20](https://github.com/hey-proxie/atomaut/blob/826437cdd8cd0b411f3e2b5e9c7cc483432a4bee/src/lib/source-reading/blank-comments-callers.test.ts#L20), [src/lib/tree-wide-guard.e2e.test.ts:13](https://github.com/hey-proxie/atomaut/blob/826437cdd8cd0b411f3e2b5e9c7cc483432a4bee/src/lib/tree-wide-guard.e2e.test.ts#L13), [src/lib/tree-wide-guard.test.ts:11](https://github.com/hey-proxie/atomaut/blob/826437cdd8cd0b411f3e2b5e9c7cc483432a4bee/src/lib/tree-wide-guard.test.ts#L11) and 3 more
- test-asserts-name other (1): [src/packaging/ci-workflow/ci-job-limits.test.ts:84](https://github.com/hey-proxie/atomaut/blob/826437cdd8cd0b411f3e2b5e9c7cc483432a4bee/src/packaging/ci-workflow/ci-job-limits.test.ts#L84)
- test-asserts-name release (1): [src/packaging/release/release-tag-on-merge.test.ts:145](https://github.com/hey-proxie/atomaut/blob/826437cdd8cd0b411f3e2b5e9c7cc483432a4bee/src/packaging/release/release-tag-on-merge.test.ts#L145)
- test-asserts-name release-per-merge (4): [src/packaging/release/release-tag-on-merge.test.ts:42](https://github.com/hey-proxie/atomaut/blob/826437cdd8cd0b411f3e2b5e9c7cc483432a4bee/src/packaging/release/release-tag-on-merge.test.ts#L42), [src/packaging/release/release-tag-on-merge.test.ts:141](https://github.com/hey-proxie/atomaut/blob/826437cdd8cd0b411f3e2b5e9c7cc483432a4bee/src/packaging/release/release-tag-on-merge.test.ts#L141), [src/packaging/release/release-tag-on-merge.test.ts:142](https://github.com/hey-proxie/atomaut/blob/826437cdd8cd0b411f3e2b5e9c7cc483432a4bee/src/packaging/release/release-tag-on-merge.test.ts#L142) and 1 more
- test-asserts-name rstest-config (1): [src/packaging/suite-slots/suite-slot-idle-verdict.e2e.test.ts:52](https://github.com/hey-proxie/atomaut/blob/826437cdd8cd0b411f3e2b5e9c7cc483432a4bee/src/packaging/suite-slots/suite-slot-idle-verdict.e2e.test.ts#L52)
- verdict-line verdict-reporter (14): [plugins/atomic-reviewer/whole-check-rule.ts:10](https://github.com/hey-proxie/atomaut/blob/826437cdd8cd0b411f3e2b5e9c7cc483432a4bee/plugins/atomic-reviewer/whole-check-rule.ts#L10), [scripts/check-changed/test-reuse.ts:64](https://github.com/hey-proxie/atomaut/blob/826437cdd8cd0b411f3e2b5e9c7cc483432a4bee/scripts/check-changed/test-reuse.ts#L64), [scripts/check-changed/test-reuse.ts:69](https://github.com/hey-proxie/atomaut/blob/826437cdd8cd0b411f3e2b5e9c7cc483432a4bee/scripts/check-changed/test-reuse.ts#L69) and 11 more
