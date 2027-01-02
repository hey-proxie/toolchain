/** The rstest check of each package that has one (HEY-683): found from text, listed by rstest itself only when its config is trusted. */
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, posix, relative, resolve } from "node:path";
import { runChild, type Cancel } from "./child.ts";
import type { Check, Problem, Setting, Unmanaged } from "./document.ts";
import type { Asked, Discovered, Listed, ListRequest, Provider, Scope, Selector } from "./provider.ts";
import { runRstest, type Suite } from "./rstest-run.ts";
import { callsOf, configFlagOf, expandedCommands, reachesCheck, rstestCallsOf, testRunsOf, takesFiles } from "./scripts.ts";
import { packageManagerOf, readJson, type Manifest, type PackageDir } from "./tree.ts";
import { satisfies } from "./versions.ts";

export const ID = "rstest";
/** Set for a child of `check`, so that one that calls `check` again is refused. */
export const INSIDE_CHECK = "TOOLCHAIN_INSIDE_CHECK";

const DEFAULT_CONFIG = /^rstest\.config\.(?:ts|mts|cts|js|mjs|cjs)$/;
const TEST_FILE = /\.(?:test|spec)\.[cm]?[jt]sx?$/;
const UNMANAGED_SCRIPT = /^(?:lint|typecheck|posttest|test:.+)$/;
const OVERRIDE_FILE = "toolchain.config.json";

const inDir = (dir: string, path: string): string => posix.normalize(posix.join(dir, path));

/** The configs named by the `--config` of the scripts that call rstest: the `test` script's alone when it calls it. */
function scriptConfigs({ dir, manifest }: PackageDir): { runsRstest: boolean; bare: boolean; named: Map<string, string> } {
  const scripts = manifest.scripts ?? {};
  // The `test` script is read through the scripts it runs, since `check` runs what they run.
  const calls = Object.entries(scripts).flatMap(([script, text]) =>
    (script === "test" ? testRunsOf(expandedCommands(script, scripts)) : callsOf(text, "rstest")).map((args) => ({ script, args })));
  const preferred = calls.some(({ script }) => script === "test") ? calls.filter(({ script }) => script === "test") : calls;
  const named = preferred.flatMap(({ script, args }) => {
    const flag = configFlagOf(args);
    return flag === undefined ? [] : [[inDir(dir, flag), script] as const];
  });
  return { runsRstest: calls.length > 0, bare: preferred.some(({ args }) => configFlagOf(args) === undefined), named: new Map(named) };
}

type Chosen = { config: string | null; setting?: Setting } | { problem: Problem };

/** The config a package's check reads. Two candidates are refused, naming both, unless the override file picks one. */
function configOf(pack: PackageDir, { files }: Scope, override: string | undefined): Chosen {
  const setting = (source: Setting["source"], value: string, path?: string): Setting => ({ setting: `rstest.config:${pack.dir}`, source, value, path });
  if (override !== undefined) {
    if (!files.includes(override)) {
      return { problem: { code: "OVERRIDE_INVALID", path: OVERRIDE_FILE, message: `${OVERRIDE_FILE} names ${override}, which is not a file of the repository` } };
    }
    return { config: override, setting: setting("override", override, OVERRIDE_FILE) };
  }
  const { named, bare } = scriptConfigs(pack);
  const defaults = files.filter((path) => posix.dirname(path) === pack.dir && DEFAULT_CONFIG.test(posix.basename(path)));
  const absent = [...named.keys()].find((path) => !files.includes(path));
  if (absent !== undefined) {
    return { problem: { code: "CONFIG_MISSING", path: inDir(pack.dir, "package.json"), message: `a script names the rstest config ${absent}, which is not a file of the repository` } };
  }
  // A call with no `--config` runs the default file, so beside a named one that is a second suite.
  const candidates = named.size === 0 ? defaults : [...new Set([...named.keys(), ...(bare ? defaults : [])])];
  if (candidates.length > 1) {
    return { problem: { code: "AMBIGUOUS_CONFIG", path: pack.dir,
      message: `two rstest configs for ${pack.dir}: ${candidates.join(" and ")}; name one in ${OVERRIDE_FILE} as {"rstest": {${JSON.stringify(pack.dir)}: "<path>"}}` } };
  }
  const [config] = candidates;
  if (config === undefined) return { config: null };
  const script = named.get(config);
  return { config, setting: script === undefined ? setting("default-file", config) : setting("script", config, inDir(pack.dir, "package.json")) };
}

const declared = ({ manifest }: PackageDir, name: string): string | undefined =>
  manifest.devDependencies?.[name] ?? manifest.dependencies?.[name] ?? manifest.peerDependencies?.[name];

/** `path` inside the nearest `node_modules` that has it, as node looks from `from` upward. */
function inNodeModules(from: string, path: string): string | null {
  for (let directory = from; ; directory = dirname(directory)) {
    const found = join(directory, "node_modules", path);
    if (existsSync(found)) return found;
    if (dirname(directory) === directory) return null;
  }
}

function installedVersion(from: string, name: string): string | null {
  const manifest = inNodeModules(from, `${name}/package.json`);
  return manifest === null ? null : (JSON.parse(readFileSync(manifest, "utf8")) as { version: string }).version;
}

/** The supported versions, as this package's own manifest declares them. */
export type Ranges = { node: string; rstest: string };

/** A script that runs the suite, or stands for it, and calls `check` again would start it inside itself. */
function selfCall(pack: PackageDir, config: string | null): Problem | undefined {
  const scripts = pack.manifest.scripts ?? {};
  const loops = ["pretest", "test", "posttest"].find((name) => reachesCheck(name, scripts)
    && (config === null || callsOf(scripts[name], "rstest").length > 0));
  if (loops === undefined) return undefined;
  return { code: "SCRIPT_CALLS_ITSELF", path: inDir(pack.dir, "package.json"),
    message: `the "${loops}" script reaches "toolchain check", which is to run that suite: give the script the test runner alone` };
}

const testCalls = (scripts: Record<string, string> = {}): ReturnType<typeof rstestCallsOf> => rstestCallsOf(expandedCommands("test", scripts));

/** A `test` script that never ends, or runs part of the suite, is no run that can verify it. */
function unrunnable(pack: PackageDir): Problem | undefined {
  const { watches, narrows } = testCalls(pack.manifest.scripts);
  if (!watches && narrows === undefined) return undefined;
  const why = watches ? "watches, so its run never completes" : `runs part of the suite (${narrows})`;
  return { code: "POLICY_VIOLATION", path: inDir(pack.dir, "package.json"), message: `the "test" script ${why}: give it a one-shot run of the whole suite` };
}

type PackageAnswer = { check?: Check; setting?: Setting; problems: Problem[] };

function checkOf(pack: PackageDir, scope: Scope, ranges: Ranges): PackageAnswer {
  const override = (scope.overrides[ID] as Record<string, string> | undefined)?.[pack.dir];
  const ownConfig = scope.files.some((path) => posix.dirname(path) === pack.dir && DEFAULT_CONFIG.test(posix.basename(path)));
  const scripted = scriptConfigs(pack).runsRstest;
  // A workspace member that only depends on rstest is run by the config above it, so a dependency alone makes a check of the root only.
  if (override === undefined && !ownConfig && !scripted && !(pack.dir === "." && declared(pack, "@rstest/core") !== undefined)) return { problems: [] };
  const chosen = configOf(pack, scope, override);
  if ("problem" in chosen) return { problems: [chosen.problem] };
  const problem = selfCall(pack, chosen.config) ?? unrunnable(pack);
  const inside = (path: string): boolean => pack.dir === "." || path.startsWith(`${pack.dir}/`);
  const check: Check = {
    id: pack.dir === "." ? ID : `${ID}:${pack.dir}`,
    provider: ID,
    scope: pack.dir,
    config: chosen.config,
    executableConfig: chosen.config !== null,
    cost: { testFilesByName: scope.files.filter((path) => inside(path) && TEST_FILE.test(path)).length },
    prerequisites: [
      { name: "node", range: ranges.node, found: process.versions.node },
      { name: "@rstest/core", range: ranges.rstest, found: installedVersion(resolve(scope.root, pack.dir), "@rstest/core") },
    ],
  };
  return { check, setting: chosen.setting, problems: problem ? [problem] : [] };
}

/** The `test` script of a package with no check is another runner's suite, so it is named too: a pass must not seem to cover it. */
const unmanagedOf = ({ dir, manifest }: PackageDir, checked: boolean): Unmanaged[] =>
  Object.keys(manifest.scripts ?? {})
    .filter((script) => UNMANAGED_SCRIPT.test(script) || (script === "test" && !(checked && testCalls(manifest.scripts).runs)))
    .map((script) => ({ scope: dir, script }));

function discover(scope: Scope, ranges: Ranges): Discovered {
  const override = scope.overrides[ID] as Record<string, string> | undefined;
  const strangers = Object.keys(override ?? {}).filter((dir) => !scope.packages.some((pack) => pack.dir === dir));
  const found = scope.packages.map((pack) => ({ pack, ...checkOf(pack, scope, ranges) }));
  // A root that only depends on rstest, beside packages with checks of their own, has no suite: a bare run there would take their files.
  const members = found.some(({ pack, check }) => pack.dir !== "." && check !== undefined);
  const dependsOnly = ({ pack, check }: (typeof found)[number]): boolean =>
    pack.dir === "." && check?.config === null && !scriptConfigs(pack).runsRstest;
  const answers = found.filter((answer) => !(members && dependsOnly(answer)));
  return {
    checks: answers.flatMap(({ check }) => check ?? []),
    configuration: answers.flatMap(({ setting }) => setting ?? []),
    problems: [
      ...strangers.map((dir): Problem => ({ code: "OVERRIDE_INVALID", path: OVERRIDE_FILE, message: `${OVERRIDE_FILE} names ${dir}, which is not a package of the repository` })),
      ...answers.flatMap(({ problems }) => problems),
    ],
    unmanaged: scope.packages.flatMap((pack) => unmanagedOf(pack, answers.some(({ check }) => check?.scope === pack.dir))),
  };
}

const ADD = { pnpm: "pnpm add -D", yarn: "yarn add -D", npm: "npm install -D" } as const;

function doctor(check: Check, { root }: { root: string }): Problem[] {
  const manager = packageManagerOf(root);
  return check.prerequisites.flatMap(({ name, range = "", found }): Problem[] => {
    if (found === null || found === undefined) {
      const install = existsSync(join(root, "node_modules")) ? `${ADD[manager]} ${name}@${range}` : `${manager} install`;
      return [{ code: "TOOL_MISSING", path: check.scope, command: install, message: `${name} is not installed for ${check.scope}` }];
    }
    if (satisfies(found, range)) return [];
    const command = name === "node" ? undefined : `${ADD[manager]} ${name}@${range}`;
    return [{ code: "VERSION_UNSUPPORTED", path: check.scope, command, message: `${name} ${found} is not supported: ${range} is` }];
  });
}

/** How long one listing may take. */
const LIST_LIMIT_MS = 120_000;

/** One `rstest list`, which runs the config: what it and its config print goes to stderr and the list is read from a file. */
function listing(check: Check, bin: string, { root, env }: Asked, which: string[]) {
  const directory = mkdtempSync(join(tmpdir(), "toolchain-list-"));
  const out = join(directory, "files.json");
  const config = check.config === null ? [] : ["--config", relative(check.scope, check.config)];
  return {
    command: process.execPath,
    args: [bin, "list", ...which, "--filesOnly", "--json", out, ...config],
    options: { cwd: join(root, check.scope), env: { ...env, [INSIDE_CHECK]: "1" }, timeout: LIST_LIMIT_MS },
    read: (): string[] => {
      const listed = JSON.parse(readFileSync(out, "utf8")) as { file: string }[];
      return [...new Set(listed.map(({ file }) => relative(root, resolve(root, check.scope, file))))].sort();
    },
    remove: (): void => rmSync(directory, { recursive: true, force: true }),
  };
}

function listedByRstest(check: Check, bin: string, asked: Asked, which: string[] = []): string[] {
  const { command, args, options, read, remove } = listing(check, bin, asked, which);
  try {
    execFileSync(command, args, { ...options, stdio: ["ignore", 2, 2] });
    return read();
  } finally {
    remove();
  }
}

function plan(check: Check, request: ListRequest): Listed {
  if (!request.trustConfig) return { files: null, reason: "config-not-trusted" };
  // The repository's own rstest, so that its version is what lists its files.
  const bin = inNodeModules(resolve(request.root, check.scope), "@rstest/core/bin/rstest.js");
  const failed = (message: string): Listed =>
    ({ files: null, reason: "list-failed", problem: { code: "LIST_FAILED", path: check.scope, message } });
  if (bin === null) return failed(`@rstest/core is not installed for ${check.scope}`);
  try {
    return { files: listedByRstest(check, bin, request).map((path) => ({ path, reason: request.reason })), reason: request.reason };
  } catch {
    return failed(`rstest could not list the files of ${check.scope}: its output is on stderr`);
  }
}

const readScripts = (root: string, check: Check): Record<string, string> =>
  (readJson(root, join(check.scope, "package.json")) as Manifest).scripts ?? {};

/**
 * The package's own `test` script where it runs rstest on this check's config, so that `check` runs what the repository runs: its other
 * steps, variables and options. Where it does not (no script, a wrapper, a config the override file picked), one plain call of the config.
 */
function suiteOf(check: Check, root: string): Suite {
  const scripts = readScripts(root, check);
  const configs = testRunsOf(expandedCommands("test", scripts)).flatMap((args) => configFlagOf(args) ?? []).map((flag) => inDir(check.scope, flag));
  const ofCheck = configs.every((config) => config === check.config);
  if (testCalls(scripts).runs && ofCheck) return { script: scripts.test };
  const config = check.config === null ? [] : ["--config", relative(check.scope, check.config)];
  const bin = inNodeModules(resolve(root, check.scope), "@rstest/core/bin/rstest.js") as string;
  return { command: process.execPath, args: [bin, "run", ...config] };
}

/** The caller has asked `doctor` first, so rstest is there. */
const run: Provider["run"] = (check, request) => runRstest(check, suiteOf(check, request.root), request);

function rstestOf(check: Check, root: string): string {
  const bin = inNodeModules(resolve(root, check.scope), "@rstest/core/bin/rstest.js");
  if (bin === null) throw new Error(`@rstest/core is not installed for ${check.scope}`);
  return bin;
}

/** The repository's own rstest, asked which tests a change reaches; it throws where it cannot say. */
const askRstest = (check: Check, asked: Asked, which: string[]): string[] => listedByRstest(check, rstestOf(check, asked.root), asked, which);

async function askedRstest(check: Check, asked: Asked, which: string[], cancel: Cancel): Promise<string[]> {
  const { command, args, options, read, remove } = listing(check, rstestOf(check, asked.root), asked, which);
  try {
    const ended = await runChild({ command, args, ...options, stdout: 2 }, cancel);
    if (ended.code !== 0) throw new Error(`rstest list ended with ${ended.error ?? ended.signal ?? ended.code}`);
    return read();
  } finally {
    remove();
  }
}

const relatedTo = (root: string, path: string): string[] => ["--related", join(root, path)];
const changedFrom = (base: string): string[] => ["--changed", base];

const ahead: Selector["ahead"] = async (check, asked, { paths, base }, cancel) => {
  const questions = [[], ...paths.map((path) => relatedTo(asked.root, path)), ...(base === undefined ? [] : [changedFrom(base)])];
  const answers = new Map<string, string[] | Error>();
  for (const which of questions) {
    if (cancel.signal !== null) break;
    answers.set(which.join("\0"), await askedRstest(check, asked, which, cancel).catch((cause: Error) => cause));
  }
  const answer = (which: string[]): string[] => {
    const found = answers.get(which.join("\0"));
    if (found === undefined || found instanceof Error) throw found ?? new Error("rstest was not asked");
    return found;
  };
  return { all: () => answer([]), related: (path) => answer(relatedTo(asked.root, path)), changed: () => answer(changedFrom(base as string)) };
};

const selector: Selector = {
  narrows: (check, root) => {
    const suite = suiteOf(check, root);
    return !("script" in suite) || takesFiles(readScripts(root, check));
  },
  related: (check, asked, path) => askRstest(check, asked, relatedTo(asked.root, path)),
  changed: (check, asked, base) => askRstest(check, asked, changedFrom(base)),
  ahead,
};

export function rstestProvider(ranges: Ranges): Provider {
  return { id: ID, discover: (scope) => discover(scope, ranges), doctor, plan, run, selector };
}
