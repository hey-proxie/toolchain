/** The rstest check of each package that has one (HEY-683): found from text, listed by rstest itself only when its config is trusted. */
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, posix, relative, resolve } from "node:path";
import type { Check, Problem, Setting, Unmanaged } from "./document.ts";
import type { Discovered, Listed, ListRequest, Provider, Scope } from "./provider.ts";
import { callsOf, configFlagOf, reachesCheck } from "./scripts.ts";
import { packageManagerOf, type PackageDir } from "./tree.ts";
import { satisfies } from "./versions.ts";

export const ID = "rstest";
/** Set for a child of `check`, so that one that calls `check` again is refused. */
export const INSIDE_CHECK = "TOOLCHAIN_INSIDE_CHECK";

const DEFAULT_CONFIG = /^rstest\.config\.(?:ts|mts|cts|js|mjs|cjs)$/;
const TEST_FILE = /\.(?:test|spec)\.[cm]?[jt]sx?$/;
const UNMANAGED_SCRIPT = /^(?:lint|typecheck|test:.+)$/;
const OVERRIDE_FILE = "toolchain.config.json";

const inDir = (dir: string, path: string): string => posix.normalize(posix.join(dir, path));

/** The configs named by the `--config` of the scripts that call rstest: the `test` script's alone when it calls it. */
function scriptConfigs({ dir, manifest }: PackageDir): { runsRstest: boolean; bare: boolean; named: Map<string, string> } {
  const calls = Object.entries(manifest.scripts ?? {}).flatMap(([script, text]) => callsOf(text, "rstest").map((args) => ({ script, args })));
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

/** The installed version of `name` as node finds it from `from`, read from its manifest. */
export function installedVersion(from: string, name: string): string | null {
  for (let directory = from; ; directory = dirname(directory)) {
    const manifest = join(directory, "node_modules", name, "package.json");
    if (existsSync(manifest)) return (JSON.parse(readFileSync(manifest, "utf8")) as { version: string }).version;
    if (dirname(directory) === directory) return null;
  }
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

type PackageAnswer = { check?: Check; setting?: Setting; problems: Problem[] };

function checkOf(pack: PackageDir, scope: Scope, ranges: Ranges): PackageAnswer {
  const override = (scope.overrides[ID] as Record<string, string> | undefined)?.[pack.dir];
  const ownConfig = scope.files.some((path) => posix.dirname(path) === pack.dir && DEFAULT_CONFIG.test(posix.basename(path)));
  const scripted = scriptConfigs(pack).runsRstest;
  // A workspace member that only depends on rstest is run by the config above it, so a dependency alone makes a check of the root only.
  if (override === undefined && !ownConfig && !scripted && !(pack.dir === "." && declared(pack, "@rstest/core") !== undefined)) return { problems: [] };
  const chosen = configOf(pack, scope, override);
  if ("problem" in chosen) return { problems: [chosen.problem] };
  const problem = selfCall(pack, chosen.config);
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
  Object.keys(manifest.scripts ?? {}).filter((script) => UNMANAGED_SCRIPT.test(script) || (script === "test" && !checked))
    .map((script) => ({ scope: dir, script }));

function discover(scope: Scope, ranges: Ranges): Discovered {
  const override = scope.overrides[ID] as Record<string, string> | undefined;
  const strangers = Object.keys(override ?? {}).filter((dir) => !scope.packages.some((pack) => pack.dir === dir));
  const answers = scope.packages.map((pack) => checkOf(pack, scope, ranges));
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

/** rstest's bin beside the package it would load, so that the repository's own version lists its files. */
function rstestBin(from: string): string | null {
  for (let directory = from; ; directory = dirname(directory)) {
    const bin = join(directory, "node_modules/@rstest/core/bin/rstest.js");
    if (existsSync(bin)) return bin;
    if (dirname(directory) === directory) return null;
  }
}

/** `rstest list` runs the config, so what it and its config print goes to stderr and the list is read from a file. */
function listFiles(check: Check, bin: string, { root, env }: ListRequest): string[] {
  const directory = mkdtempSync(join(tmpdir(), "toolchain-list-"));
  const out = join(directory, "files.json");
  try {
    const config = check.config === null ? [] : ["--config", relative(check.scope, check.config)];
    execFileSync(process.execPath, [bin, "list", "--filesOnly", "--json", out, ...config],
      { cwd: join(root, check.scope), env: { ...env, [INSIDE_CHECK]: "1" }, stdio: ["ignore", 2, 2], timeout: 120_000 });
    const listed = JSON.parse(readFileSync(out, "utf8")) as { file: string }[];
    return [...new Set(listed.map(({ file }) => relative(root, resolve(root, check.scope, file))))].sort();
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

function plan(check: Check, request: ListRequest): Listed {
  if (!request.trustConfig) return { files: null, reason: "config-not-trusted" };
  const bin = rstestBin(resolve(request.root, check.scope));
  const failed = (message: string): Listed =>
    ({ files: null, reason: "list-failed", problem: { code: "LIST_FAILED", path: check.scope, message } });
  if (bin === null) return failed(`@rstest/core is not installed for ${check.scope}`);
  try {
    return { files: listFiles(check, bin, request).map((path) => ({ path, reason: request.reason })), reason: request.reason };
  } catch {
    return failed(`rstest could not list the files of ${check.scope}: its output is on stderr`);
  }
}

export function rstestProvider(ranges: Ranges): Provider {
  return { id: ID, discover: (scope) => discover(scope, ranges), doctor, plan };
}
