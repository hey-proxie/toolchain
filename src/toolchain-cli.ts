#!/usr/bin/env node
// @ts-check
// command: say what a repository can verify, whether it can, and what a run would do
/**
 * THE `toolchain` BIN (HEY-683). With `--json`, stdout holds exactly one verification document (`verification.ts`) and everything else goes to
 * stderr. `capabilities`, `doctor` and `check --plan` run no code of the repository; `--trust-config` lets the plan run its rstest config.
 * Exit: 0 pass or skipped, 1 refused, 2 what cannot be read or a wrong command line.
 */
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { capabilities, doctor, plan, type PlanRequest, type Request } from "./verification/commands.ts";
import type { Kind, VerificationDocument } from "./verification/document.ts";
import { describeDocument } from "./verification/human.ts";
import { providersFor } from "./verification/providers.ts";
import type { Env } from "./verification/redact.ts";
import { exitCodeFor } from "./verification/status.ts";

export type Output = { log: (line: string) => void; error: (line: string) => void };
export type Context = { cwd: string; env: Env };

const USAGE = "usage: toolchain capabilities|doctor [--root <dir>] [--json]\n       toolchain check --plan (--full | --changed [--base <ref>]) [--trust-config] [--root <dir>] [--json]";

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
    ...(options.plan ? [] : ["this version only plans: give --plan"]),
  ];
}

const KIND_OF: Record<string, Kind> = { capabilities: "capabilities", doctor: "doctor", check: "plan" };

const MANIFEST = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as
  { version: string; engines: { node: string }; peerDependencies: Record<string, string> };

function requestOf({ root }: Options, { cwd, env }: Context): Request {
  const ranges = { node: MANIFEST.engines.node, rstest: MANIFEST.peerDependencies["@rstest/core"] };
  return { root: root ?? cwd, version: MANIFEST.version, providers: providersFor(ranges), env };
}

/** A wrong command line of a known command is answered with its own document, so that a `--json` reader always gets one. */
function usageAnswer(request: Request, kind: Kind, messages: string[]): VerificationDocument {
  const document = capabilities({ ...request, providers: [] });
  const { schemaVersion, toolchain, repository } = document;
  return { schemaVersion, kind, toolchain, repository, configuration: [], status: "infrastructure-error",
    problems: messages.map((message) => ({ code: "USAGE", message })) };
}

function documentOf(options: Options, request: Request): VerificationDocument {
  const kind = KIND_OF[options.command as string];
  const wrong = misuse(options);
  if (wrong.length > 0) return usageAnswer(request, kind, wrong);
  if (kind === "capabilities") return capabilities(request);
  if (kind === "doctor") return doctor(request);
  const planned: PlanRequest = { ...request, mode: options.full ? "full" : "changed", base: options.base, trustConfig: options.trustConfig };
  return plan(planned);
}

/** The command. Returns the exit code instead of exiting, so a test can run it. */
export function main(argv: string[], output: Output = console, context: Context = { cwd: process.cwd(), env: process.env }): number {
  const options = optionsOf(argv);
  if (!Object.hasOwn(KIND_OF, options.command ?? "")) {
    output.error(USAGE);
    return exitCodeFor("infrastructure-error");
  }
  const document = documentOf(options, requestOf(options, context));
  output.log(options.json ? JSON.stringify(document, null, 2) : describeDocument(document));
  if (document.problems.some(({ code }) => code === "USAGE")) output.error(USAGE);
  return exitCodeFor(document.status);
}

// Run as the `toolchain` bin (a symlink in node_modules/.bin, so both sides are resolved); importing the module runs nothing.
const entry = process.argv[1];
if (entry !== undefined && existsSync(entry) && realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url))) {
  process.exitCode = main(process.argv.slice(2));
}
