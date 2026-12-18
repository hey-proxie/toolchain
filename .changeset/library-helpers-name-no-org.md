---
"@hey-proxie/toolchain": minor
---

The library helpers name no organisation. `isolation-gate` (`packedRangeProblems`, `internalDependencies`, `checkIsolation`), `worktree-resolution` and `walk-scope-discovery` (`packageIndex`) take a `scope` option (`"@acme"`) for the packages that count as the repository's own, and read it from the root `package.json` name when it is not given; an unscoped root with no `scope` throws. `packageIndex` also takes `names`, the unscoped package names to index (default none). `productHome(repoRoot, { manifest })` reads `package.json` unless told another manifest, and `PRODUCT_HOME_SOURCE` is now `package.json`. Breaking in 0.x: `A11IGN_PROJECT_ROOT` is `TOOLCHAIN_PROJECT_ROOT` and `A11Y_ALLOW_FOREIGN_RESOLUTION` is `TOOLCHAIN_ALLOW_FOREIGN_RESOLUTION`, with no alias. A repository that passes `scope: "@a11ign"`, `names: ["a11ign"]` and `manifest: "packages/cli/package.json"` gets the 0.17.4 behaviour.
