/**
 * WHERE THE GATES INSTALL AND RUN (HEY-682): a new folder under the system's temporary folder, outside any `node_modules`, and child processes
 * that see none of this machine's settings: no `NODE_PATH`, no token, a home folder, a package cache and a store of their own.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

/** What a child needs to find programs and print text. Everything else is left behind. */
const KEPT = ["PATH", "LANG", "LC_ALL", "COREPACK_HOME"];
const RUN_LIMIT_MS = 300_000;
const OUTPUT_LIMIT = 1 << 26;

export function cleanEnv(from: NodeJS.ProcessEnv, root: string): NodeJS.ProcessEnv {
  const kept = Object.fromEntries(KEPT.flatMap((name) => (from[name] === undefined ? [] : [[name, from[name]]])));
  // pnpm 11 reads `pnpm_config_*` and no longer `npm_config_*`, so the store is named both ways.
  const store = join(root, "pnpm-store");
  return { ...kept, HOME: join(root, "home"), TMPDIR: join(root, "tmp"), npm_config_cache: join(root, "npm-cache"), npm_config_store_dir: store, pnpm_config_store_dir: store };
}

/** Node resolves a bare import from every parent's `node_modules`, so one above the consumer would supply what the tarball does not. */
export function assertNoAncestorNodeModules(dir: string): void {
  for (let at = dir; ; at = dirname(at)) {
    const found = join(at, "node_modules");
    if (existsSync(found)) throw new Error(`not isolated: ${found} is above ${dir}; set TMPDIR to a folder with no node_modules above it`);
    if (dirname(at) === at) return;
  }
}

export type Ran = { status: number | null; output: string; stdout: string };
export type RunOptions = { cwd: string; env?: NodeJS.ProcessEnv; timeout?: number };

export type Sandbox = {
  root: string;
  /** A new folder of this name inside the sandbox. */
  dir: (name: string) => string;
  /** Run and return how it ended, whatever the status. */
  attempt: (command: string, args: string[], options: RunOptions) => Ran;
  /** Run and return stdout; a status other than 0 throws with everything the command printed. */
  run: (command: string, args: string[], options: RunOptions) => string;
  remove: () => void;
};

export function createSandbox(from: NodeJS.ProcessEnv = process.env): Sandbox {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "clean-consumer-")));
  try {
    assertNoAncestorNodeModules(root);
  } catch (cause) {
    rmSync(root, { recursive: true, force: true });
    throw cause;
  }
  const env = cleanEnv(from, root);
  for (const name of ["home", "tmp"]) mkdirSync(join(root, name));
  const attempt: Sandbox["attempt"] = (command, args, options) => {
    const ran = spawnSync(command, args, { cwd: options.cwd, env: { ...env, ...options.env }, encoding: "utf8", timeout: options.timeout ?? RUN_LIMIT_MS, maxBuffer: OUTPUT_LIMIT });
    const why = ran.error === undefined ? "" : `\n${ran.error.message}`;
    return { status: ran.status, stdout: ran.stdout ?? "", output: `${ran.stdout ?? ""}${ran.stderr ?? ""}${why}` };
  };
  return {
    root,
    attempt,
    dir: (name) => {
      const dir = join(root, name);
      mkdirSync(dir, { recursive: true });
      return dir;
    },
    run: (command, args, options) => {
      const ran = attempt(command, args, options);
      if (ran.status !== 0) throw new Error(`\`${[command, ...args].join(" ")}\` exited ${ran.status}:\n${ran.output}`);
      return ran.stdout;
    },
    remove: () => rmSync(root, { recursive: true, force: true }),
  };
}
