/**
 * THIS REPOSITORY'S SUITE RUNS UNDER A LEASE OF THE HOST (HEY-578), where the host has atomaut: a whole one-shot run, with or without the word
 * `run`, starts itself again under `atomaut budget run --suite`, so it waits its turn among the host's other suites.
 * It asks by the COMMAND, what atomaut offers other repositories: a file inside the installed tool can move, and did, which left the suite running uncounted.
 * The published package learns nothing of atomaut (HEY-298), and a machine without it needs nothing.
 */
import { type ChildProcess, spawn } from "node:child_process";
import { statSync } from "node:fs";
import { constants, cpus } from "node:os";
import { basename } from "node:path";

/** Set for the run started under `budget run`, so a lease that marks nothing cannot start a chain of restarts. */
export const RESTARTED_ENV = "TOOLCHAIN_SUITE_LEASED";

/** atomaut's marks of a process that is inside a budget run: the run's name and its number of jobs. */
const RUN_ENV = "ATOMAUT_BUDGET_RUN";
const JOBS_ENV = "ATOMAUT_BUDGET_JOBS";
const SIGNALS = ["SIGINT", "SIGTERM", "SIGHUP"] as const;
/** As many named test files as atomaut runs without a suite's turn. */
const FEW_FILES = 4;
const TEST_FILE = /\.test\.[cm]?[jt]sx?$/;
/** The file names rstest is started by. */
const PROGRAMS = ["rstest", "rstest.js"];
/** The words rstest takes for a verb; any other first word is a filter. */
const VERBS = ["run", "watch", "list", "merge-reports", "init"];
/** The options that take the next word, whatever it says. */
const VALUE_OPTIONS = ["--config", "-c", "--testNamePattern", "-t", "--project", "--reporter", "--reporters"];
/** The long spellings of the watch option, its negation included. */
const LONG_WATCH = /^--(?:no-)?watch(?:=|$)/;
/** `-w`, alone or in a group of short options. */
const SHORT_WATCH = /^-[a-zA-Z]*w[a-zA-Z]*(?:=|$)/;
/** A watch option that says no by itself. */
const WATCH_OFF = /^--no-watch$|=false$/;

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

/** Whether `argv` is a one-shot rstest run of more than a few named test files. A folder, a pattern or an option may select the whole suite. */
function isSuiteRun(argv: readonly string[]): boolean {
  if (!PROGRAMS.includes(basename(argv[1] ?? ""))) return false;
  const named = oneShotWords(argv.slice(2));
  return named !== null && (named.length === 0 || named.length > FEW_FILES || !named.every(isTestFile));
}

/**
 * The words of a one-shot run without its verb; null when `words` watch, list or run no test.
 * A short rule after rstest 0.12.6, not a copy of its option table: of an option it does not know, it can mistake a filter or a value spelled like a verb.
 */
function oneShotWords(words: readonly string[]): string[] | null {
  const end = words.indexOf("--");
  const read = end === -1 ? words : words.slice(0, end);
  const at = verbAt(read);
  if (at === null) return isWatching(read) ? null : [...words];
  return words[at] === "run" ? words.filter((_, index) => index !== at) : null;
}

/** Where the verb stands: the first word that is no option and no option's value, if it is a verb. */
function verbAt(words: readonly string[]): number | null {
  for (let at = 0; at < words.length; at += 1) {
    const word = words[at] as string;
    if (VERBS.includes(word)) return at;
    if (!word.startsWith("-")) return null;
    if (takesNext(word, words[at + 1])) at += 1;
  }
  return null;
}

/** Whether `next` is `option`'s value. No verb knows the watch option, so a verb after it is a filter. Of an option not listed, a verb is taken for the verb. */
function takesNext(option: string, next = ""): boolean {
  if (VALUE_OPTIONS.includes(option)) return true;
  if (option.includes("=") || next.startsWith("-")) return false;
  // `--no-watch` has no value in rstest: the word after it is a filter, which only a verb has to be read past.
  if (option === "--no-watch") return VERBS.includes(next);
  return isWatchOption(option) || !VERBS.includes(next);
}

const isWatchOption = (word: string): boolean => LONG_WATCH.test(word) || SHORT_WATCH.test(word);

/**
 * Whether `words`, which hold no verb, ask rstest to watch. Of its two spellings, long and short, the one written first decides.
 * rstest 0.12.6 keeps the values of a repeated option as a list, which always watches; `--no-watch` starts the long spelling's list again.
 */
function isWatching(words: readonly string[]): boolean {
  const first = words.find(isWatchOption);
  if (first === undefined) return false;
  const spelling = LONG_WATCH.test(first) ? LONG_WATCH : SHORT_WATCH;
  const reset = spelling === LONG_WATCH ? words.lastIndexOf("--no-watch") : 0;
  const [at, ...repeats] = words.flatMap((word, index) => (index >= reset && spelling.test(word) ? [index] : []));
  return repeats.length > 0 || !saysNo(words[at as number] as string, words[(at as number) + 1]);
}

const saysNo = (option: string, next?: string): boolean => WATCH_OFF.test(option) || next === "false";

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
