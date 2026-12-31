import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { cpus, tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { leaseHostSuite, leasedWorkers } from "./host-suite-lease.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const RSTEST = join(ROOT, "node_modules", "@rstest", "core", "bin", "rstest.js");
const HELPER = fileURLToPath(new URL("./host-suite-lease.ts", import.meta.url));
/** A whole-suite command line that selects no test, so only the config does anything. */
const NO_TEST = ["run", "--passWithNoTests", "no-such-test-file"];
/** A command line that asks for a lease, by its option, and runs one quick file. */
const ONE_FILE = ["run", "--passWithNoTests", "scripts/tsconfig-base.test.ts"];

/** This environment without what an outer runner or budget run says, so it does not decide these tests. */
function hostEnv(over: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith("ATOMAUT_BUDGET_")));
  delete env.CI;
  delete env.TOOLCHAIN_SUITE_LEASED;
  return { ...env, ...over };
}

async function inTemporary(use: (directory: string) => void | Promise<void>): Promise<void> {
  const directory = mkdtempSync(join(tmpdir(), "host-suite-lease-"));
  try {
    await use(directory);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

/** An `atomaut` of `directory`, a shell script of `body`, which finds its own folder in `$here`; answers a `PATH` that has it first. */
function standIn(directory: string, body: string, mode = 0o755): string {
  const file = join(directory, "atomaut");
  writeFileSync(file, `#!/bin/sh\nhere=$(dirname "$0")\n${body}\n`);
  chmodSync(file, mode);
  return [directory, "/usr/bin", "/bin"].join(delimiter);
}

const RECORDS = `printf '%s\\0' "$@" >> "$here/asked"\nexit 7`;
const REFUSES = `echo 'budget: this stand-in refuses' >&2\nexit 1`;
const MARKS_NOTHING = `echo started >> "$here/starts"\nwhile [ "$1" != -- ]; do shift; done\nshift\nexec "$@"`;
const WAITS_FOR_SIGTERM = `trap 'echo TERM > "$here/signal"; exit 5' TERM\necho ready > "$here/ready"\nsleep 60 &\nwait`;

const ownRun = (args: string[], env: NodeJS.ProcessEnv) => {
  const ran = spawnSync(process.execPath, [RSTEST, ...args], { cwd: ROOT, env, encoding: "utf8", timeout: 120_000 });
  return { status: ran.status, stderr: ran.stderr, output: `${ran.stdout}${ran.stderr}` };
};

/** What the stand-in that records was asked, one argument each. */
const askedOf = (directory: string): string[] => readFileSync(join(directory, "asked"), "utf8").split("\0").slice(0, -1);

/** What the helper answers for `rstest` with `args`, on the `PATH` and environment given. */
async function lease(args: string[], env: NodeJS.ProcessEnv): Promise<{ status: number | null; said: string[] }> {
  const said: string[] = [];
  const status = await leaseHostSuite({ argv: [process.execPath, RSTEST, ...args], env, write: (text) => said.push(text) });
  return { status, said };
}

test("the arguments are a suite's budget run of this very command, and its exit status is passed on", () =>
  inTemporary(async (directory) => {
    const env = hostEnv({ PATH: standIn(directory, RECORDS) });
    assert.deepEqual(await lease(["run", "-t", "a name"], env), { status: 7, said: [] });
    const jobs = Math.max(1, Math.floor(cpus().length / 2));
    assert.deepEqual(askedOf(directory), ["budget", "run", "--name=toolchain-suite", "--suite", `--jobs=${jobs}`, "--",
      process.execPath, ...process.execArgv, RSTEST, "run", "-t", "a name"]);
  }));

test("the suite asks for half the host's cores, and for no fewer than 1", () =>
  inTemporary(async (directory) => {
    const env = hostEnv({ PATH: standIn(directory, RECORDS) });
    for (const [cores, jobs] of [[16, 8], [5, 2], [1, 1]] as const) {
      rmSync(join(directory, "asked"), { force: true });
      await leaseHostSuite({ argv: [process.execPath, RSTEST, "run"], env, cores });
      assert.ok(askedOf(directory).includes(`--jobs=${jobs}`), `${cores} cores: ${askedOf(directory).join(" ")}`);
    }
  }));

test("on a runner, inside a budget run, on another verb and on a few named files nothing is started", () =>
  inTemporary(async (directory) => {
    const PATH = standIn(directory, RECORDS);
    const file = "scripts/tsconfig-base.test.ts";
    const cases: [string[], NodeJS.ProcessEnv][] = [
      [["run"], { CI: "true" }],
      [["run"], { ATOMAUT_BUDGET_RUN: "1:outer" }],
      [["run"], { ATOMAUT_BUDGET_JOBS: "2" }],
      [["list"], {}],
      [["run", file], {}],
      [["run", file, file, file, join(ROOT, file)], {}],
    ];
    for (const [args, over] of cases) {
      assert.deepEqual(await lease(args, hostEnv({ PATH, ...over })), { status: null, said: [] }, `${args.join(" ")} ${JSON.stringify(over)}`);
    }
    assert.equal(existsSync(join(directory, "asked")), false);
  }));

test("a folder, a pattern, a missing file, five files and an option each ask for a lease", () =>
  inTemporary(async (directory) => {
    const env = hostEnv({ PATH: standIn(directory, RECORDS) });
    const file = "scripts/tsconfig-base.test.ts";
    const cases = [
      ["run"],
      ["run", "scripts"],
      ["run", "tsconfig-base"],
      ["run", "scripts/no-such.test.ts"],
      ["run", "scripts/host-suite-lease.ts"],
      ["run", file, file, file, file, file],
      ["run", "-t", "name"],
      ["run", file, "--update"],
    ];
    for (const args of cases) assert.equal((await lease(args, env)).status, 7, args.join(" "));
  }));

test("a one-shot run without the word `run`, or with its verb behind an option, asks for a lease with its own command line", () =>
  inTemporary(async (directory) => {
    const env = hostEnv({ PATH: standIn(directory, RECORDS) });
    const cases = [
      [],
      ["scripts"],
      ["--coverage"],
      ["--config", "rstest.config.ts", "run"],
      ["-c", "list"],
      ["--config", "list"],
      ["--coverage", "-t", "list"],
      ["--config=rstest.config.ts", "scripts", "list"],
      ["-t", "list"],
      ["--testNamePattern", "list"],
      ["--project", "list"],
      ["--reporter", "list"],
      ["--reporters", "list"],
      ["--config=rstest.config.ts"],
      ["scripts", "list"],
      ["--coverage", "scripts"],
      ["--", "list"],
      ["--", "-w"],
      ["-t", "one", "--", "--watch"],
      ["--watch=false"],
      ["-w=false"],
      ["--watch", "false"],
      ["--no-watch"],
      ["--watch", "--no-watch"],
      ["--no-watch", "-w"],
      ["--watch=false", "-w"],
      ["-w=false", "--watch"],
      ["-w", "false"],
      ["-w", "false", "--no-watch"],
      ["--watch=true", "run"],
      ["--watch", "--watch", "--no-watch"],
      ["--no-watch", "--no-watch"],
      ["-w=false", "--watch", "--watch"],
      ["--no-watch", "-w", "-w=false"],
      ["--no-watch", "scripts", "list"],
      ["--no-watch", "true", "init"],
      ["--watch", "--no-watch", "scripts", "list"],
    ];
    for (const args of cases) {
      rmSync(join(directory, "asked"), { force: true });
      assert.equal((await lease(args, env)).status, 7, args.join(" "));
      const asked = askedOf(directory);
      assert.deepEqual(asked.slice(asked.indexOf("--") + 1), [process.execPath, ...process.execArgv, RSTEST, ...args], args.join(" "));
    }
  }));

test("a run that watches, lists, merges, initialises or names a few test files starts nothing", () =>
  inTemporary(async (directory) => {
    const env = hostEnv({ PATH: standIn(directory, RECORDS) });
    const file = "scripts/tsconfig-base.test.ts";
    const cases = [
      [file],
      [file, file, file, file],
      ["watch"],
      ["-t", "one", "watch"],
      ["-w"],
      ["--watch"],
      ["--watch=true"],
      ["scripts", "-w"],
      ["-uw"],
      ["-wu"],
      ["-w", "--", "scripts"],
      ["-w", "run"],
      ["--watch", "run"],
      ["--no-watch", "--watch"],
      ["-w", "--no-watch"],
      ["-uw", "--no-watch"],
      ["-w", "--watch=false"],
      ["--no-watch", "-w", "--watch"],
      ["--watch", "-t", "run"],
      ["-w", "-c", "run"],
      ["--watch", "--watch=false"],
      ["-w", "-w=false"],
      ["-w=false", "-w=false"],
      ["--watch", "--watch", "false"],
      ["--no-watch", "--watch=false"],
      ["--watch", "--no-watch", "--watch=false"],
      ["--config", "rstest.config.ts", "list"],
      ["--config=rstest.config.ts", "list"],
      ["--shard", "1/1", "list"],
      ["--globals", "list"],
      ["merge-reports"],
      ["init"],
    ];
    for (const args of cases) assert.deepEqual(await lease(args, env), { status: null, said: [] }, args.join(" "));
    assert.equal(existsSync(join(directory, "asked")), false);
  }));

test("rstest is known by either of its file names, and no other program asks for a lease", () =>
  inTemporary(async (directory) => {
    const env = hostEnv({ PATH: standIn(directory, RECORDS) });
    const answers = async (argv: string[]) => leaseHostSuite({ argv: [process.execPath, ...argv], env });
    assert.equal(await answers(["/somewhere/rstest"]), 7);
    rmSync(join(directory, "asked"));
    for (const argv of [[], ["command.mjs"], ["command.mjs", "run"], ["/somewhere/not-rstest.js", "run"]]) {
      assert.equal(await answers(argv), null, argv.join(" "));
    }
    assert.equal(existsSync(join(directory, "asked")), false);
  }));

test("a refusal makes this repository's run without the word `run` red, with its reason", () =>
  inTemporary((directory) => {
    const ran = ownRun(["--passWithNoTests", "no-such-test-file"], hostEnv({ PATH: standIn(directory, REFUSES) }));
    assert.equal(ran.status, 1, ran.output);
    assert.match(ran.stderr, /budget: this stand-in refuses/);
  }));

test("on a host without the command the helper says nothing and lets the run go on", () =>
  inTemporary(async (directory) => {
    assert.deepEqual(await lease(["run"], hostEnv({ PATH: directory })), { status: null, said: [] });
  }));

test("on a host without the command this repository's suite runs as before", () =>
  inTemporary((directory) => {
    const ran = ownRun(ONE_FILE, hostEnv({ PATH: directory }));
    assert.equal(ran.status, 0, ran.output);
    assert.match(ran.output, /tsconfig/);
    assert.doesNotMatch(ran.output, /host-suite-lease:|budget/);
  }));

test("a refusal makes this repository's run red, with its reason, and no test starts", () =>
  inTemporary((directory) => {
    const ran = ownRun([...ONE_FILE, "--reporter=verbose"], hostEnv({ PATH: standIn(directory, REFUSES) }));
    assert.equal(ran.status, 1, ran.output);
    assert.match(ran.stderr, /budget: this stand-in refuses/);
    assert.doesNotMatch(ran.output, /tsconfig\.base|Test Files|VERDICT/);
  }));

test("a budget run that marks no lease is red, said, and started once", () =>
  inTemporary((directory) => {
    const ran = ownRun(NO_TEST, hostEnv({ PATH: standIn(directory, MARKS_NOTHING) }));
    assert.equal(ran.status, 1, ran.output);
    assert.match(ran.stderr, /`atomaut budget run` marked no lease/);
    assert.equal(readFileSync(join(directory, "starts"), "utf8"), "started\n");
  }));

test("an atomaut that may not be run is red and said", () =>
  inTemporary(async (directory) => {
    standIn(directory, RECORDS, 0o644);
    const { status, said } = await lease(["run"], hostEnv({ PATH: directory }));
    assert.equal(status, 1);
    assert.equal(said.length, 1);
    assert.match(said[0] ?? "", /^host-suite-lease: `atomaut` could not be started \(.*EACCES.*\), so this suite does not run\n$/);
  }));

test("a budget run ended by a signal is red with 128 plus its number", () =>
  inTemporary(async (directory) => {
    const env = hostEnv({ PATH: standIn(directory, "kill -KILL $$") });
    assert.equal((await lease(["run"], env)).status, 137);
  }));

/** Wait until `path` is there, for at most half a minute. */
async function appeared(path: string): Promise<void> {
  for (let looked = 0; looked < 300 && !existsSync(path); looked += 1) await new Promise((done) => setTimeout(done, 100));
  assert.ok(existsSync(path), `${path} never appeared`);
}

test("SIGTERM to this repository's run reaches the budget run, whose status comes back", () =>
  inTemporary(async (directory) => {
    const env = hostEnv({ PATH: standIn(directory, WAITS_FOR_SIGTERM) });
    const run = spawn(process.execPath, [RSTEST, ...NO_TEST], { cwd: ROOT, env, stdio: "ignore" });
    const ended = new Promise<number | null>((done) => run.once("exit", done));
    try {
      await appeared(join(directory, "ready"));
      run.kill("SIGTERM");
      assert.equal(await ended, 5);
      assert.equal(readFileSync(join(directory, "signal"), "utf8"), "TERM\n");
    } finally {
      run.kill("SIGKILL");
    }
  }));

test("a whole number of 1 or more in the lease's jobs is the number of workers, and nothing else is", () => {
  assert.equal(leasedWorkers({ ATOMAUT_BUDGET_JOBS: "1" }), 1);
  assert.equal(leasedWorkers({ ATOMAUT_BUDGET_JOBS: "12" }), 12);
  for (const jobs of [undefined, "", "0", "-2", "2.5", "many"]) assert.equal(leasedWorkers({ ATOMAUT_BUDGET_JOBS: jobs }), undefined, String(jobs));
});

/** The `pool` of this repository's own config, loaded in a process with `env`. */
function ownPool(env: NodeJS.ProcessEnv): { type: string; maxWorkers?: number; execArgv: string[] } {
  const config = pathToFileURL(join(ROOT, "rstest.config.ts")).href;
  const code = `const { default: config } = await import(${JSON.stringify(config)}); console.log(JSON.stringify(config.pool));`;
  const ran = spawnSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", code], { cwd: ROOT, env, encoding: "utf8" });
  assert.equal(ran.status, 0, ran.stderr);
  return JSON.parse(ran.stdout) as ReturnType<typeof ownPool>;
}

test("this repository's config takes its workers from the lease and keeps the rest of the shared pool", () => {
  const shared = ownPool(hostEnv());
  const leased = ownPool(hostEnv({ ATOMAUT_BUDGET_JOBS: "97" }));
  assert.deepEqual(leased, { ...shared, maxWorkers: 97 });
  assert.deepEqual(ownPool(hostEnv({ ATOMAUT_BUDGET_JOBS: "0" })), shared);
});

/** The installed command, by its full path, or null where this host has none (CI's runners). */
const INSTALLED = (process.env.PATH ?? "").split(delimiter).map((folder) => join(folder, "atomaut"))
  .find((file) => statSync(file, { throwIfNoEntry: false })?.isFile()) ?? null;
const real = { skip: INSTALLED === null ? "no `atomaut` on PATH: the installed command's words cannot be checked here" : false };

test("the installed command names the verb and flags this asks with", real, () => {
  const help = spawnSync(INSTALLED as string, ["budget", "--help"], { encoding: "utf8" });
  const run = help.stdout.split("\n").find((line) => line.includes("budget run ")) ?? "";
  for (const word of ["--name=", "--jobs=", "--suite"]) assert.ok(run.includes(word), `${word} is not in: ${help.stdout}`);
});

test("the installed command's refusal makes this repository's run red, and no test starts", real, () =>
  inTemporary((directory) => {
    const inside = `ATOMAUT_BUDGET_RUN=1:outer exec '${INSTALLED}' "$@"`;
    standIn(directory, inside);
    const path = `${directory}${delimiter}${process.env.PATH}`;
    const ran = ownRun([...ONE_FILE, "--reporter=verbose"], hostEnv({ PATH: path }));
    assert.equal(ran.status, 1, ran.output);
    assert.match(ran.stderr, /already inside budget run/);
    assert.doesNotMatch(ran.output, /tsconfig\.base|Test Files|VERDICT/);
  }));

test("a command really starts under the installed `budget run --suite`, and its exit status comes back", real, (context) =>
  inTemporary(async (directory) => {
    // A host file whose state directory holds no board: nothing is asked of the host's board, which this suite may itself be waiting on.
    writeFileSync(join(directory, "host.json"), JSON.stringify({ stateDir: directory }));
    // Named as rstest, or no lease is asked for.
    const command = join(directory, "rstest.js");
    writeFileSync(command, `console.log("under " + process.env.ATOMAUT_BUDGET_RUN); process.exit(7);\n`);
    const driver = join(directory, "driver.mjs");
    writeFileSync(driver, `const { leaseHostSuite } = await import(${JSON.stringify(pathToFileURL(HELPER).href)});
process.exit(await leaseHostSuite({ argv: [process.execPath, ${JSON.stringify(command)}, "run"] }) ?? 99);\n`);
    const env = hostEnv({ ATOMAUT_HOST: join(directory, "host.json") });
    delete env.ATOMAUT_TICKET_HOST;
    delete env.ATOMAUT_RUN_UNIT;
    const ran = await endedUnlessHeld(spawn(process.execPath, ["--import", "tsx", driver], { cwd: ROOT, env, detached: true }));
    if (ran.held !== null) return context.skip(`the host is short of memory: ${ran.held}`);
    assert.equal(ran.status, 7, ran.output);
    assert.match(ran.output, /under \d+:toolchain-suite/);
  }));

/** Whether the command's `output` says it waits because the host is short of memory, the one case the real start is skipped in (the plan, under Tests). */
const isShortOfMemory = (output: string): boolean => output.includes("waits for memory");

test("only a host short of memory is a reason to skip the real start", () => {
  assert.equal(isShortOfMemory("budget: board not answering: local estimate; waits for memory: the host has 0.1 GB available; waiting"), true);
  for (const said of ["budget: waits for CPU: asks for 8 jobs, 1 free; waiting", "budget: waits while the host is under pressure (io); waiting",
    "budget: board not answering: local estimate (connect ENOENT)"]) assert.equal(isShortOfMemory(said), false, said);
});

/** How `child` ended, with all it said; ended early, with what it said as `held`, when the command says the host is short of memory. */
async function endedUnlessHeld(child: ReturnType<typeof spawn>): Promise<{ status: number | null; output: string; held: string | null }> {
  let output = "";
  let held: string | null = null;
  const hear = (chunk: Buffer): void => {
    output += chunk;
    if (held !== null || !isShortOfMemory(output)) return;
    held = output.trim();
    process.kill(-(child.pid as number), "SIGTERM");
  };
  child.stdout?.on("data", hear);
  child.stderr?.on("data", hear);
  const status = await new Promise<number | null>((done) => child.once("close", done));
  return { status, output, held };
}
