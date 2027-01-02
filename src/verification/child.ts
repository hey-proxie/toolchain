/** One process of a run (HEY-683): started once, its output routed, and the signals this process gets passed on to it. */
import { execFileSync, spawn, type ChildProcess } from "node:child_process";

/** What ended the run from outside, if anything, and how to tell the child of the moment. */
export type Cancel = { signal: NodeJS.Signals | null; tell?: (signal: NodeJS.Signals) => void };

const PASSED_ON: NodeJS.Signals[] = ["SIGINT", "SIGTERM", "SIGHUP"];

/** Until the function it answers is called, a signal to this process is noted in `cancel` and passed on. */
export function forwardSignals(cancel: Cancel): () => void {
  const forward = (signal: NodeJS.Signals): void => {
    cancel.signal ??= signal;
    cancel.tell?.(signal);
  };
  PASSED_ON.forEach((signal) => void process.on(signal, forward));
  return () => PASSED_ON.forEach((signal) => void process.off(signal, forward));
}

/** Every process below `pid`, as `ps` has them; none where there is no `ps`. */
function descendantsOf(pid: number): number[] {
  let table: string;
  try {
    table = execFileSync("ps", ["-A", "-o", "pid=,ppid="], { encoding: "utf8" });
  } catch {
    return [];
  }
  const parents = table.trim().split("\n").map((line) => line.trim().split(/\s+/).map(Number));
  const below = (parent: number): number[] => parents.filter(([, of]) => of === parent).flatMap(([child]) => [child, ...below(child)]);
  return below(pid);
}

/**
 * A shell does not pass a signal on, so what runs under it is told, and the shell is left to end with it. The child stays in this process's
 * group, so that whoever kills the group takes the whole run.
 */
function tellBelow(child: ChildProcess, signal: NodeJS.Signals): void {
  const below = descendantsOf(child.pid as number);
  if (below.length === 0) child.kill(signal);
  for (const pid of below) {
    try {
      process.kill(pid, signal);
    } catch {
      // It has ended.
    }
  }
}

/**
 * A `script` is run by the shell, as a package manager runs one; else `command` is started with `args`. A command that runs scripts itself
 * (a package manager) has its whole `tree` told of a signal.
 */
export type Command = ({ script: string } | { command: string; args: string[]; tree?: boolean }) & { cwd: string; env: Record<string, string | undefined>; stdout: 1 | 2; timeout?: number };
export type Ended = { code: number | null; signal: NodeJS.Signals | null; error?: string };

export function runChild(run: Command, cancel: Cancel): Promise<Ended> {
  const options = { cwd: run.cwd, env: run.env, timeout: run.timeout, stdio: ["ignore", run.stdout, 2] as ["ignore", 1 | 2, 2] };
  return new Promise((done) => {
    const child = "script" in run ? spawn(run.script, { ...options, shell: true }) : spawn(run.command, run.args, options);
    cancel.tell = (signal) => {
      if ("script" in run) return tellBelow(child, signal);
      // The children first: once the manager has ended they are nobody's, and `ps` no longer finds them below it.
      if (run.tree) tellBelow(child, signal);
      child.kill(signal);
    };
    child.once("error", (error) => done({ code: null, signal: null, error: error.message }));
    child.once("exit", (code, signal) => done({ code, signal }));
  });
}
