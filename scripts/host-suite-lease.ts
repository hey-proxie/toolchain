/**
 * THIS REPOSITORY'S SUITE RUNS UNDER A LEASE OF THE HOST (HEY-578), where the host has atomaut: a whole `rstest run` starts itself again under
 * `atomaut budget run --suite`, so it waits its turn among the host's other suites. It asks by the COMMAND, what atomaut offers other repositories:
 * a file inside the installed tool can move, and did, which left the suite running uncounted.
 * The published package learns nothing of atomaut (HEY-298), and a machine without it needs nothing.
 */
import { type ChildProcess, spawn } from "node:child_process";
import { statSync } from "node:fs";
import { constants, cpus } from "node:os";

/** Set for the run started under `budget run`, so a lease that marks nothing cannot start a chain of restarts. */
export const RESTARTED_ENV = "TOOLCHAIN_SUITE_LEASED";

/** atomaut's marks of a process that is inside a budget run: the run's name and its number of jobs. */
const RUN_ENV = "ATOMAUT_BUDGET_RUN";
const JOBS_ENV = "ATOMAUT_BUDGET_JOBS";
const SIGNALS = ["SIGINT", "SIGTERM", "SIGHUP"] as const;
/** As many named test files as atomaut runs without a suite's turn. */
const FEW_FILES = 4;
const TEST_FILE = /\.test\.[cm]?[jt]sx?$/;

type Env = Record<string, string | undefined>;

/** This process is the default; each part is for a test. */
export interface SuiteLeaseRequest {
  argv?: readonly string[];
  env?: Env;
  write?: (text: string) => void;
  cores?: number;
}

/**
 * Run this very command under a suite's lease, and answer the status this process is to end with. Null when the caller is to go on itself: the run
 * needs no lease, it is already under one, or the host has no `atomaut`. A lease that is refused is never gone around: its status is not 0.
 */
export async function leaseHostSuite(request: SuiteLeaseRequest = {}): Promise<number | null> {
  const { argv = process.argv, env = process.env, write = toStderr, cores = cpus().length } = request;
  if (env.CI || isInsideBudgetRun(env) || !isSuiteRun(argv)) return null;
  if (env[RESTARTED_ENV] !== undefined) {
    write("host-suite-lease: `atomaut budget run` marked no lease on the run it started, so this suite does not run\n");
    return 1;
  }
  return runUnderLease(leaseArguments(argv, cores), env, write);
}

/** The test workers the lease in `env` allows, or undefined when it names no whole number of 1 or more. */
export function leasedWorkers(env: Env = process.env): number | undefined {
  const jobs = Number(env[JOBS_ENV]);
  return Number.isInteger(jobs) && jobs >= 1 ? jobs : undefined;
}

const toStderr = (text: string): void => void process.stderr.write(text);

const isInsideBudgetRun = (env: Env): boolean => env[RUN_ENV] !== undefined || env[JOBS_ENV] !== undefined;

/** Whether `argv` is an `rstest run` of more than a few named test files. A folder, a pattern or an option may select the whole suite. */
function isSuiteRun(argv: readonly string[]): boolean {
  if (argv[2] !== "run") return false;
  const named = argv.slice(3);
  return named.length === 0 || named.length > FEW_FILES || !named.every(isTestFile);
}

const isTestFile = (path: string): boolean => TEST_FILE.test(path) && (statSync(path, { throwIfNoEntry: false })?.isFile() ?? false);

/** The arguments of `atomaut` that run the command of `argv` again as a suite, on half the host's `cores`: the host's, since `availableParallelism` says only what a CPU quota leaves the caller. */
function leaseArguments(argv: readonly string[], cores: number): string[] {
  const jobs = Math.max(1, Math.floor(cores / 2));
  return ["budget", "run", "--name=toolchain-suite", "--suite", `--jobs=${jobs}`, "--", process.execPath, ...process.execArgv, ...argv.slice(1)];
}

/** Run `atomaut` with `args` on this process's terminal, and answer as it ends; null when there is no such command. */
function runUnderLease(args: string[], env: Env, write: (text: string) => void): Promise<number | null> {
  return new Promise((done) => {
    const cannotStart = (error: NodeJS.ErrnoException): void => {
      if (error.code === "ENOENT") return done(null);
      write(`host-suite-lease: \`atomaut\` could not be started (${error.message}), so this suite does not run\n`);
      done(1);
    };
    try {
      const child = spawn("atomaut", args, { env: { ...env, [RESTARTED_ENV]: "1" }, stdio: "inherit" });
      const stopForwarding = forwardSignals(child);
      child.once("error", (error) => {
        stopForwarding();
        cannotStart(error);
      });
      child.once("exit", (code, signal) => {
        stopForwarding();
        done(signal === null ? (code ?? 1) : 128 + constants.signals[signal]);
      });
    } catch (error) {
      cannotStart(error as NodeJS.ErrnoException);
    }
  });
}

/** Pass the signals this process gets on to `child`, until the function it answers is called. */
function forwardSignals(child: ChildProcess): () => void {
  const forward = (signal: NodeJS.Signals): void => void child.kill(signal);
  SIGNALS.forEach((signal) => void process.on(signal, forward));
  return () => SIGNALS.forEach((signal) => void process.off(signal, forward));
}
