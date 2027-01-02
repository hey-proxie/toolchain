import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// HEY-710: A CONSUMER'S `rstest.config.ts` TYPE-CHECKS UNDER THE SHARED BASE. The base sets `declaration`, so `tsc` must be able to name the
// type of the exported config from the consumer's own directory, and under pnpm it cannot name a type of a package it reaches only through
// this one (TS2883). The scratch project is laid out as pnpm lays one out, links to real paths, and reads the BUILT package (`pretest`).

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const requireFromHere = createRequire(import.meta.url);
const packageDir = (name: string): string => dirname(requireFromHere.resolve(`${name}/package.json`));
const TSC = join(packageDir("typescript"), "bin", "tsc");
const LINKED = {
  "@hey-proxie/toolchain": ROOT,
  "@rstest/core": packageDir("@rstest/core"),
  "@types/node": packageDir("@types/node"),
};

const IMPORT_DEFINE = 'import { defineToolchainConfig } from "@hey-proxie/toolchain/rstest-config";\n';
const SHARED = `const shared = defineToolchainConfig({ root: import.meta.dirname, include: ["src/**/*.test.ts"] });\n`;
const CALL = 'defineToolchainConfig({ root: import.meta.dirname, include: ["src/**/*.test.ts"] })';

const CONFIGS = {
  "the default export": `${IMPORT_DEFINE}export default ${CALL};\n`,
  "a named export": `${IMPORT_DEFINE}export const config = ${CALL};\n`,
  "defineConfig over a spread with projects": `import { defineConfig } from "@rstest/core";
${IMPORT_DEFINE}${SHARED}export default defineConfig({ ...shared, projects: [{ name: "unit", plugins: shared.plugins }] });
`,
  "a spread annotated with the re-exported RstestConfig": `${IMPORT_DEFINE}import type { RstestConfig } from "@hey-proxie/toolchain/rstest-config";
${SHARED}const config: RstestConfig = { ...shared, name: "unit" };
export default config;
`,
};

function typeCheck(config: string): { status: number | null; output: string } {
  const dir = mkdtempSync(join(tmpdir(), "rstest-config-declaration-"));
  try {
    for (const [name, target] of Object.entries(LINKED)) {
      mkdirSync(dirname(join(dir, "node_modules", name)), { recursive: true });
      symlinkSync(target, join(dir, "node_modules", name), "dir");
    }
    writeFileSync(join(dir, "package.json"), JSON.stringify({ type: "module" }));
    writeFileSync(join(dir, "rstest.config.ts"), config);
    const tsconfig = { extends: "@hey-proxie/toolchain/tsconfig.base.json", compilerOptions: { noEmit: true }, include: ["rstest.config.ts"] };
    writeFileSync(join(dir, "tsconfig.json"), JSON.stringify(tsconfig));
    const run = spawnSync(process.execPath, [TSC, "-p", dir], { encoding: "utf8" });
    return { status: run.status, output: `${run.stdout}${run.stderr}` };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

for (const [shape, config] of Object.entries(CONFIGS)) {
  test(`a consumer's rstest.config.ts type-checks: ${shape}`, () => {
    const { status, output } = typeCheck(config);
    assert.equal(status, 0, output);
  });
}
