#!/usr/bin/env node
// @ts-check
// command: say what a repository can verify, whether it can, what a run would do, and run it
/**
 * THE `toolchain` BIN (HEY-683). With `--json`, stdout holds exactly one verification document (`verification.ts`) and everything else goes to
 * stderr. `capabilities`, `doctor` and `check --plan` run no code of the repository; `--trust-config` lets the plan run its rstest config.
 * `check` without `--plan` runs the suites.
 * Exit: 0 pass or skipped; 1 failed, incomplete or refused; 2 infrastructure, what cannot be read or a wrong command line; 128 plus the signal's
 * number when a signal ended the run.
 */
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { capabilities, doctor, misused, plan, type PlanRequest, type Request } from "./verification/commands.ts";
import type { Kind, VerificationDocument } from "./verification/document.ts";
import { describeDocument } from "./verification/human.ts";
import { check, type CheckRequest } from "./verification/run.ts";
import { providersFor } from "./verification/providers.ts";
import type { Env } from "./verification/redact.ts";
import { exitCodeFor } from "./verification/status.ts";

export type Output = { log: (line: string) => void; error: (line: string) => void };
export type Context = { cwd: string; env: Env };

const USAGE = "usage: toolchain capabilities|doctor [--root <dir>] [--json]\n       toolchain check [--plan] (--full | --changed [--base <ref>]) [--trust-config] [--root <dir>] [--json]";

type Options = { command?: string; root?: string; base?: string; json: boolean; full: boolean; changed: boolean; plan: boolean; trustConfig: boolean; wrong: string[] };

const SWITCHES = { "--json": "json", "--full": "full", "--changed": "changed", "--plan": "plan", "--trust-config": "trustConfig" } as const;
const VALUES = { "--root": "root", "--base": "base" } as const;
const CHECK_ONLY = ["full", "changed", "plan", "trustConfig", "base"] as const;

function optionsOf([command, ...args]: string[]): Options {
  const options: Options = { command, json: false, full: false, changed: false, plan: false, trustConfig: false, wrong: [] };
  for (let at = 0; at < args.length; at += 1) {
    const arg = args[at];
    const value = args[at + 1];
    if (Object.hasOwn(SWITCHES, arg)) options[SWITCHES[arg as keyof typeof SWITCHES]] = true;
    else if (Object.hasOwn(VALUES, arg) && value !== undefined && !value.startsWith("-")) {
      options[VALUES[arg as keyof typeof VALUES]] = value;
      at += 1;
    } else options.wrong.push(`unknown or incomplete argument ${arg}`);
  }
  return options;
}

/** What is wrong with a command line of a known command. */
function misuse(options: Options): string[] {
  const { command, full, changed, base, wrong } = options;
  if (command !== "check") return [...wrong, ...CHECK_ONLY.filter((name) => options[name]).map((name) => `${name} is an option of check only`)];
  return [
    ...wrong,
    ...(full === changed ? ["check takes one of --full and --changed"] : []),
    ...(base !== undefined && !changed ? ["--base goes with --changed"] : []),
  ];
}

const KIND_OF: Record<string, Kind> = { capabilities: "capabilities", doctor: "doctor", check: "plan" };

const MANIFEST = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as
  { version: string; engines: { node: string }; peerDependencies: Record<string, string> };

function requestOf({ root }: Options, { cwd, env }: Context): Request {
  const ranges = { node: MANIFEST.engines.node, rstest: MANIFEST.peerDependencies["@rstest/core"] };
  return { root: root ?? cwd, version: MANIFEST.version, providers: providersFor(ranges), env };
}

const kindOf = ({ command, plan: planning }: Options): Kind => (command === "check" && !planning ? "result" : KIND_OF[command as string]);

function documentOf(options: Options, request: Request): VerificationDocument {
  const kind = kindOf(options);
  const wrong = misuse(options);
  if (wrong.length > 0) return misused(request, kind, wrong);
  if (kind === "capabilities") return capabilities(request);
  if (kind === "doctor") return doctor(request);
  const planned: PlanRequest = { ...request, mode: options.full ? "full" : "changed", base: options.base, trustConfig: options.trustConfig };
  return plan(planned);
}

const print = (document: VerificationDocument, { json }: Options, output: Output): void =>
  output.log(json ? JSON.stringify(document, null, 2) : describeDocument(document));

async function runCheck(options: Options, request: Request, output: Output): Promise<number> {
  const asked: CheckRequest = { ...request, mode: options.full ? "full" : "changed", base: options.base, stdout: options.json ? 2 : 1 };
  const { document, signal } = await check(asked);
  print(document, options, output);
  return exitCodeFor(document.status, signal);
}

/** The command. Returns the exit code instead of exiting, so a test can run it; a run of the suites returns it later. */
export function main(argv: string[], output: Output = console, context: Context = { cwd: process.cwd(), env: process.env }): number | Promise<number> {
  const options = optionsOf(argv);
  if (!Object.hasOwn(KIND_OF, options.command ?? "")) {
    output.error(USAGE);
    return exitCodeFor("infrastructure-error");
  }
  const request = requestOf(options, context);
  if (kindOf(options) === "result" && misuse(options).length === 0) return runCheck(options, request, output);
  const document = documentOf(options, request);
  print(document, options, output);
  if (document.problems.some(({ code }) => code === "USAGE")) output.error(USAGE);
  return exitCodeFor(document.status);
}

// Run as the `toolchain` bin (a symlink in node_modules/.bin, so both sides are resolved); importing the module runs nothing.
const entry = process.argv[1];
if (entry !== undefined && existsSync(entry) && realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url))) {
  process.exitCode = await main(process.argv.slice(2));
}
