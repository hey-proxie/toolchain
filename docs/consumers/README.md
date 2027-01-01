# Who uses the toolchain

Written by `scripts/consumer-inventory.ts` (HEY-681). It only reads: it never installs, imports or runs anything from a repository it reads.

| File | What it holds |
|---|---|
| `inventory.md` | The tables a person reads. |
| `inventory.json` | Every observation, each with its file, line and commit. `schema` is `1`; the types are in `scripts/consumer-inventory/types.ts`. |
| `revisions.json` | Each repository, its state and the commit read. The later phases start from these. |
| `exceptions.json` | Written by hand: intended differences (each needs a reason), constraints (each cites a line that is checked on every scan) and repositories to leave out. |
| `reference-2027-01-01.json` | The snapshot taken by hand in the ticket, which the scan is compared with. |

## Write it again

A live scan needs `gh` signed in:

```bash
pnpm exec tsx scripts/consumer-inventory.ts --org a11ign --also hey-proxie/atomaut --reference docs/consumers/reference-2027-01-01.json --out docs/consumers
```

An offline scan needs no network and no token. Put one checkout of each repository under one folder; each is read at its `HEAD` commit, so uncommitted work is not read. `--expect` lists the repositories to expect, so that one not supplied is `absent`, never "has no toolchain":

```bash
pnpm exec tsx scripts/consumer-inventory.ts --checkouts <folder> --expect docs/consumers/revisions.json --exceptions docs/consumers/exceptions.json --reference docs/consumers/reference-2027-01-01.json --out <folder for the result>
```

A folder that is not a git checkout is read as it stands, without following a symbolic link. The same revisions and the same hand-written files give the same bytes.

A private repository is listed and not read, so that a committed report holds nothing from it. `--include-private` reads it: keep that result out of public places. An offline scan cannot tell that a supplied checkout is private: pass `--expect` with the live scan's `revisions.json`, and what that lists as out of scope is not read.

## What it cannot show

- Branch protection and trust bindings. They are recorded as `not-read`; the required checks listed are only those a ruleset file in a repository names.
- What runs. A use is a mention in a committed file: `executed` means it is in a file that is code or configuration, outside a comment, changelog, changeset, acceptance file or ADR. A file in a fixtures folder is `fixture`: data a test reads.
- A bin run by its name alone is counted only in a repository whose manifests declare the toolchain.
- A call of a reusable workflow is followed only into a repository of the scan, and only when the pinned commit is in the checkout. A shallow clone holds one commit, so a pin to an older one reads `followed: false`.
- Only `pnpm-lock.yaml` and `package-lock.json` are read. A file over 2 MiB that is not a lockfile is listed under "not read".

## Findings of 1 January 2027

- `screenreader-worker` declares `0.17.2` where the others have `0.17.4` because its Dependabot npm job of 28 December [failed](https://github.com/a11ign/screenreader-worker/actions/runs/52235538304): it found `0.17.4`, then `pnpm update` under a seven-day minimum release age reported `update_not_possible`. Every repository moved to `0.17.2` on 21 December, when `0.17.4` was three days old; the others moved on to `0.17.4` on the 28th.
- `a11ign/a11ign` locks two older copies of the toolchain, `0.5.0` and `0.15.0`, through published versions of `screenreader-fleet`, which has it in `dependencies`.
- `control` declares `^0.17.3` and resolves `0.17.3`.
