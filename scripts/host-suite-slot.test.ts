import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { holdHostSuiteSlot } from "./host-suite-slot.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const RSTEST = join(ROOT, "node_modules", "@rstest", "core", "bin", "rstest.js");

/** A fake tool folder under a fresh home, whose slot module is `source`; it is told `TAKEN`, the file to record a taken slot in. */
function fakeTool(source: string | null): { home: string; toolDir: string; taken: string } {
  const home = mkdtempSync(join(tmpdir(), "host-suite-slot-"));
  const toolDir = join(home, ".atomaut", "tool", "current");
  const taken = join(home, "taken");
  mkdirSync(join(toolDir, "src"), { recursive: true });
  if (source !== null) writeFileSync(join(toolDir, "src", "suite-slot-hold.ts"), `const TAKEN = ${JSON.stringify(taken)};\n${source}`);
  return { home, toolDir, taken };
}

const RECORDS = `import { writeFileSync } from "node:fs";
export async function holdSuiteSlot({ label }: { label: string }): Promise<void> { writeFileSync(TAKEN, label); }`;

/** This repository's `rstest run`, with `home` as the home folder and no test selected, so only the config does anything. */
function runOwnSuite(home: string): void {
  const env: NodeJS.ProcessEnv = { ...process.env, HOME: home };
  delete env.CI;
  execFileSync(process.execPath, [RSTEST, "run", "--passWithNoTests", "no-such-test-file"], { cwd: ROOT, env, stdio: "pipe" });
}

/** What a run of the helper says on stderr, with `env` as its environment. */
async function held(toolDir: string, env: Record<string, string> = {}): Promise<string[]> {
  const said: string[] = [];
  await holdHostSuiteSlot({ checkout: "/a/checkout", toolDir, env, write: (text) => said.push(text) });
  return said;
}

test("the slot is taken from the tool folder, under a label naming the checkout", async () => {
  const { home, toolDir, taken } = fakeTool(RECORDS);
  try {
    assert.deepEqual(await held(toolDir), []);
    assert.equal(readFileSync(taken, "utf8"), "rstest (/a/checkout)");
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("on a runner no slot is taken and nothing is said", async () => {
  const { home, toolDir, taken } = fakeTool(RECORDS);
  try {
    assert.deepEqual(await held(toolDir, { CI: "true" }), []);
    assert.equal(existsSync(taken), false);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("with no tool folder the suite runs, and nothing is said", async () => {
  assert.deepEqual(await held(join(tmpdir(), "no-such-tool-folder", "current")), []);
});

test("a slot module that cannot be used costs one line, and the suite runs", async () => {
  const cases: [string | null, RegExp][] = [
    [null, /does not load \(.+\)/],
    ["export const = ;", /does not load \(.+\)/],
    ["export const other = 1;", /has no holdSuiteSlot/],
  ];
  for (const [source, why] of cases) {
    const { home, toolDir } = fakeTool(source);
    try {
      const said = await held(toolDir);
      assert.equal(said.length, 1);
      assert.match(said[0] ?? "", why);
      assert.match(said[0] ?? "", /^host-suite-slot: [^\n]+, so this suite runs with no slot\n$/);
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  }
});

test("a refused slot fails the run with the tool's message", async () => {
  const { home, toolDir } = fakeTool(`export async function holdSuiteSlot(): Promise<void> { throw new Error("flock not found on PATH"); }`);
  try {
    await assert.rejects(held(toolDir), /flock not found on PATH/);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("this repository's own rstest config takes the slot", () => {
  const { home, taken } = fakeTool(RECORDS);
  try {
    runOwnSuite(home);
    assert.equal(readFileSync(taken, "utf8"), `rstest (${ROOT})`);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

// rstest loads a config that threw a second time, and by then the tool may count this process as inside a slot.
test("a slot refused once fails this repository's own run, though a second try would pass", () => {
  const { home } = fakeTool(`export async function holdSuiteSlot(): Promise<void> {
  if (process.env.FAKE_SLOT) return;
  process.env.FAKE_SLOT = "0";
  throw new Error("ionice failed");
}`);
  try {
    assert.throws(() => runOwnSuite(home), (error: { stderr: Buffer }) => /ionice failed/.test(String(error.stderr)));
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});
