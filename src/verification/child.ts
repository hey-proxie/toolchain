/** One process of a run (HEY-683): started once, its output routed, and the signals this process gets passed on to it. */
import { spawn, type ChildProcess } from "node:child_process";

/** What ended the run from outside, if anything, and the child to tell of it. */
export type Cancel = { signal: NodeJS.Signals | null; child?: ChildProcess };

const PASSED_ON: NodeJS.Signals[] = ["SIGINT", "SIGTERM", "SIGHUP"];

/** Until the function it answers is called, a signal to this process is noted in `cancel` and passed to the child of the moment. */
export function forwardSignals(cancel: Cancel): () => void {
  const forward = (signal: NodeJS.Signals): void => {
    cancel.signal ??= signal;
    cancel.child?.kill(signal);
  };
  PASSED_ON.forEach((signal) => void process.on(signal, forward));
  return () => PASSED_ON.forEach((signal) => void process.off(signal, forward));
}

export type Command = { command: string; args: string[]; cwd: string; env: Record<string, string | undefined>; stdout: 1 | 2 };
export type Ended = { code: number | null; signal: NodeJS.Signals | null; error?: string };

export function runChild({ command, args, cwd, env, stdout }: Command, cancel: Cancel): Promise<Ended> {
  return new Promise((done) => {
    const child = spawn(command, args, { cwd, env, stdio: ["ignore", stdout, 2] });
    cancel.child = child;
    child.once("error", (error) => done({ code: null, signal: null, error: error.message }));
    child.once("exit", (code, signal) => done({ code, signal }));
  });
}
