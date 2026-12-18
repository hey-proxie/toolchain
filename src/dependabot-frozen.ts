/**
 * THE PACKAGES FROZEN IN EVERY REPOSITORY, WHATEVER ITS EXTRAS SAY: none. The toolchain freezes nothing on its own authority (A11-253, under A11-251).
 *
 * A repository freezes a package in its own `.github/dependabot-extra.json`, under `<ecosystem>.frozen` as `{ name, reason }` (README, "Dependency
 * updates"). `dependabot-config` writes each one into that ecosystem's `ignore` before anything else, as `FROZEN: <reason>`, so Dependabot never
 * proposes a move of it. This list is the one place a toolchain release could freeze a name for every consumer at once; it stays exported so the
 * `./dependabot-frozen` entry point does not change, and it is empty so a new repository inherits no one's policy.
 */

export type FrozenPackage = { name: string; reason: string };

export const FROZEN: readonly FrozenPackage[] = [];
