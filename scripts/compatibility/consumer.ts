/** The four things a consumer does with the installed package: install it, import every export, type-check against it and run a test. */
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, sep } from "node:path";
import { pathToFileURL } from "node:url";
import type { Sandbox } from "./sandbox.ts";

export const PACKAGE_NAME = "@hey-proxie/toolchain";
/** The peers a consumer installs beside the package; the ranges are the package's own, read from its manifest, never retyped. */
const PEERS = ["@rstest/core", "@rstest/coverage-v8", "@rslib/core"];
const COMPILERS = ["typescript@^6", "@types/node@^26"];

export type Manifest = {
  name: string;
  version: string;
  peerDependencies: Record<string, string>;
  exports: Record<string, string | { types?: string; default?: string }>;
  bin?: Record<string, string>;
  files?: string[];
};

export const readManifest = (dir: string): Manifest => JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as Manifest;

export const specifiersOf = (manifest: Manifest): string[] => Object.keys(manifest.exports).map((key) => `${manifest.name}/${key.slice(2)}`);

export const peerSpecs = (manifest: Manifest): string[] => [...PEERS.map((peer) => `${peer}@${manifest.peerDependencies[peer]}`), ...COMPILERS];

export const installedDir = (consumer: string): string => join(consumer, "node_modules", PACKAGE_NAME);

export function newConsumer(sandbox: Sandbox, name: string): string {
  const consumer = sandbox.dir(name);
  writeFileSync(join(consumer, "package.json"), JSON.stringify({ name: "clean-consumer", private: true, type: "module" }));
  return consumer;
}

/** There is no fallback: an install that fails fails the gate, and nothing else is installed in its place. */
export function npmInstall(sandbox: Sandbox, consumer: string, specs: string[]): void {
  sandbox.run("npm", ["install", "--no-audit", "--no-fund", ...specs], { cwd: consumer });
}

/** A package this repository has and the consumer did not install must not be importable there. */
export function assertNoLeak(sandbox: Sandbox, consumer: string, onlyHere: { name: string; repository: string }): string {
  createRequire(pathToFileURL(join(onlyHere.repository, "package.json"))).resolve(onlyHere.name);
  const probe = `import(${JSON.stringify(onlyHere.name)}).then(() => process.exit(3), (cause) => process.exit(cause.code === "ERR_MODULE_NOT_FOUND" ? 0 : 4));`;
  const { status, output } = sandbox.attempt(process.execPath, ["--input-type=module", "-e", probe], { cwd: consumer });
  assert.equal(status, 0, `not isolated: ${onlyHere.name}, which only this repository installs, resolves from the consumer (exit ${status}) ${output}`);
  return "isolated: a package only this repository has does not resolve";
}

/** Each specifier resolves inside the consumer's own copy of the package, and imports (a JSON one: is a file that was shipped). */
const IMPORT_PROBE = `
import { existsSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
const [inside, ...specifiers] = process.argv.slice(2);
const failed = [];
for (const specifier of specifiers) {
  try {
    const path = fileURLToPath(import.meta.resolve(specifier));
    if (!existsSync(path)) throw new Error("not shipped: " + path);
    if (!realpathSync(path).startsWith(inside)) throw new Error("not the installed package: " + path);
    if (!specifier.endsWith(".json")) await import(specifier);
  } catch (cause) {
    failed.push("does not import: " + specifier + ": " + cause.message);
  }
}
if (failed.length > 0) { console.error(failed.join("\\n")); process.exit(1); }
console.log("imported " + specifiers.length + " specifiers");
// The hook one export registers on import is harmless here, and the process ends.
process.exit(0);
`;

export function importEverySpecifier(sandbox: Sandbox, consumer: string, specifiers: string[]): string {
  assert.ok(specifiers.length > 0, "positive control: the installed package exports something");
  writeFileSync(join(consumer, "imports.mjs"), IMPORT_PROBE);
  const inside = `${realpathSync(installedDir(consumer))}${sep}`;
  const said = sandbox.run(process.execPath, ["imports.mjs", inside, ...specifiers], { cwd: consumer }).trim();
  // An export that ends the process on import would leave the later ones unread, with status 0.
  assert.equal(said, `imported ${specifiers.length} specifiers`, `not every specifier was imported; the probe said: ${said}`);
  return said;
}

const NAMED_IMPORTS = [
  ["rstest-config", "defineToolchainConfig, type ToolchainOptions"],
  ["entries", "entriesFromExports, entryProblems"],
  ["rslib-presets", "libraryPreset"],
  ["verdict-reporter", "verdictLine"],
  ["merge-child-coverage", "runChildCoverage, type ChildCoverageRun"],
];

export function typecheckAsConsumer(sandbox: Sandbox, consumer: string, specifiers: string[]): string {
  const modules = specifiers.filter((specifier) => !specifier.endsWith(".json"));
  writeFileSync(join(consumer, "consumer.ts"), [
    ...NAMED_IMPORTS.map(([module, names]) => `import { ${names} } from "${PACKAGE_NAME}/${module}";`),
    `export const used = [defineToolchainConfig, entriesFromExports, entryProblems, libraryPreset, verdictLine, runChildCoverage];`,
    `export type Shapes = [ToolchainOptions, ChildCoverageRun];`,
    `// Every specifier's declarations are read, the two a worker loads by path included (their types are the module's own).`,
    `export type Everything = [${modules.map((specifier) => `typeof import("${specifier}")`).join(", ")}];`,
    "",
  ].join("\n"));
  writeFileSync(join(consumer, "tsconfig.json"), JSON.stringify({
    compilerOptions: { target: "ES2022", module: "NodeNext", moduleResolution: "NodeNext", strict: true, skipLibCheck: false, noEmit: true, types: ["node"] },
    include: ["consumer.ts"],
  }));
  sandbox.run(process.execPath, [join(consumer, "node_modules/typescript/bin/tsc"), "-p", "tsconfig.json"], { cwd: consumer });
  return "consumer tsc (skipLibCheck false): 0 errors";
}

export type TestRun = { status: number | null; verdict: string; output: string; records: string };

/** One `rstest run` of a folder of the consumer, configured by the package's `defineToolchainConfig`. */
export function runRstest(sandbox: Sandbox, consumer: string, project: { name: string; files: Record<string, string> }): TestRun {
  const root = join(consumer, project.name);
  mkdirSync(root);
  const config = `import { defineToolchainConfig } from "${PACKAGE_NAME}/rstest-config";
export default defineToolchainConfig({ root: import.meta.dirname, include: ["*.test.mjs"] });
`;
  for (const [file, text] of Object.entries({ "rstest.config.mjs": config, ...project.files })) writeFileSync(join(root, file), text);
  const records = join(root, "records");
  // `AI_AGENT` makes rstest treat the run as an agent's, which is what adds the verdict reporter.
  const env = { AI_AGENT: "clean-consumer", A11Y_RSTEST_RECORD_DIR: records };
  const { status, output } = sandbox.attempt(join(consumer, "node_modules/.bin/rstest"), ["run"], { cwd: root, env, timeout: 60_000 });
  return { status, output, records, verdict: output.split("\n").filter((line) => line.startsWith("VERDICT")).at(-1) ?? "" };
}

const ONE_TEST = `import { test } from "node:test";\nimport assert from "node:assert/strict";\ntest("a consumer's test runs on rstest through the shim", () => { assert.equal(1, 1); });\n`;

/** `rstest run` over one test: the verdict line must say the test ran. */
export function runOneTest(sandbox: Sandbox, consumer: string): string {
  const run = runRstest(sandbox, consumer, { name: "one-test", files: { "one.test.mjs": ONE_TEST } });
  assert.equal(run.status, 0, `rstest exited ${run.status}:\n${run.output}`);
  assert.match(run.verdict, /^VERDICT pass: 1 test in 1 file/, `no passing VERDICT line:\n${run.output}`);
  assert.ok(readdirSync(run.records).length > 0, "the run record was written");
  return run.verdict;
}

const FAILING_TEST = `import { test } from "node:test";\nimport assert from "node:assert/strict";\ntest("a consumer's test fails", () => { assert.equal(1, 2); });\n`;

/** One passing and one failing test: the verdict line must say which it was. */
export function runPassingAndFailingTest(sandbox: Sandbox, consumer: string): string {
  const passed = runOneTest(sandbox, consumer);
  const failed = runRstest(sandbox, consumer, { name: "one-failing-test", files: { "fails.test.mjs": FAILING_TEST } });
  assert.notEqual(failed.status, 0, `the failing run exited 0:\n${failed.output}`);
  assert.match(failed.verdict, /^VERDICT fail: 1 of 1 test failed in 1 file/, `no failing VERDICT line:\n${failed.output}`);
  return `${passed}; ${failed.verdict}`;
}

/** The 1.x that HEY-709 was filed on. Exact, so that a new release of rstest cannot turn CI red by itself. */
const RSTEST_1 = "1.0.2";

/** The packed package beside an rstest 1.x, which renamed the statuses a reporter is given. */
export function runOnRstest1(sandbox: Sandbox, tarball: string): string {
  const consumer = newConsumer(sandbox, "consumer-rstest-1x");
  // 1.x is outside the declared peer range, where npm stops with ERESOLVE and pnpm only warns.
  npmInstall(sandbox, consumer, ["--legacy-peer-deps", tarball, `@rstest/core@${RSTEST_1}`]);
  assert.equal(readManifest(join(consumer, "node_modules/@rstest/core")).version, RSTEST_1, "the run would not be on rstest 1.x");
  return `@rstest/core@${RSTEST_1}: ${runPassingAndFailingTest(sandbox, consumer)}`;
}
