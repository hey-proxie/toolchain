/**
 * THIS REPOSITORY RUNS ITS OWN TESTS ON ITS OWN CONFIG, the way every consumer does (ADR 0043, Decision 3), so the config is exercised by
 * the thing it configures. It imports the BUILT package, `dist`, and never `src/`: a worker is started with
 * `--import <path to the alias hook>`, the hook is a sibling `.mjs` of the config's own entry, and Node cannot strip types from a `.ts`
 * hook on every host this runs on (`process.versions.amaro` is undefined on the agent host's 22.22.1). `pnpm test` builds first (`pretest`).
 *
 * On a host with atomaut it first starts itself again under `atomaut budget run --suite`, which covers `pnpm test` and every other one-shot
 * run of the whole suite, with or without the word `run` (`scripts/host-suite-lease.ts`), and takes its workers from that lease.
 */
import { fileURLToPath } from "node:url";
import { defineToolchainConfig } from "./dist/rstest-config.mjs";
import { leaseHostSuite, leasedWorkers } from "./scripts/host-suite-lease.ts";

const root = fileURLToPath(new URL(".", import.meta.url));
// The run under the lease, or a refused one, has ended: this process ends with its status, before rstest collects a test.
const status = await leaseHostSuite();
if (status !== null) process.exit(status);

const shared = defineToolchainConfig({
  root,
  include: ["src/**/*.test.ts", "scripts/**/*.test.ts"],
});
const maxWorkers = leasedWorkers();

export default maxWorkers === undefined ? shared : { ...shared, pool: { ...(shared.pool as object), maxWorkers } };
