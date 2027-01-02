/**
 * WHICH TEST FILES `--changed` SELECTS (HEY-684): the one place it is decided. The repository's own rstest says which tests each changed file
 * reaches, and whatever is not accounted for runs everything. A doubt only ever widens.
 */
import { readFileSync } from "node:fs";
import { basename, extname, join, matchesGlob, relative } from "node:path";
import { localImports } from "../lib/local-import-closure.ts";
import { changesSince, type Changes, type Unknown } from "./changes.ts";
import type { Check, Exclusion, SelectedFile, Selection, SelectionReport } from "./document.ts";
import type { Provider, Selector } from "./provider.ts";
import type { Env } from "./redact.ts";
import type { SelectionSettings } from "./settings.ts";
import type { PackageDir } from "./tree.ts";

export type Mode = "full" | "changed";

/** One rstest call for each changed file, so no more than this many. */
const MOST_FILES = 20;

/** Files no import graph accounts for, though a test may import one: what installs, builds, configures or runs the tests. */
const WIDENS = /(?:^|\/)(?:package\.json|package-lock\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml|yarn\.lock|bun\.lockb?|\.npmrc|toolchain\.config\.json|tsconfig[^/]*\.json|(?:rstest|rslib)\.config\.[cm]?[jt]s)$|^\.github\//;

export type Examined = { root: string; env: Env; base?: string; settings: SelectionSettings; files: string[] };

/** What is known before the repository's code is run: what changed, and what its policy takes out. */
export type Seen = Examined & { changes: Changes | Unknown; ignored: Exclusion[]; changed: string[] };

const globOf = (globs: string[], path: string): string | undefined => globs.find((glob) => matchesGlob(path, glob));

export function seenBy(examined: Examined): Seen {
  const changes = changesSince(examined.root, examined.base);
  const all = "unknown" in changes ? [] : changes.files;
  const ignored = all.flatMap((path) => {
    const glob = globOf(examined.settings.ignore, path);
    return glob === undefined ? [] : [{ path, reason: `ignored-by:${glob}` }];
  });
  return { ...examined, changes, ignored, changed: all.filter((path) => !ignored.some((one) => one.path === path)) };
}

/** Why no test is to run, or undefined when one may be: known without asking rstest. */
export function nothingToRun({ changes, changed, files, settings }: Seen): "nothing-changed" | "no-test-selected" | undefined {
  if ("unknown" in changes || changed.length > 0 || files.some((path) => globOf(settings.always, path) !== undefined)) return undefined;
  return changes.files.length === 0 ? "nothing-changed" : "no-test-selected";
}

/** A check and every test file it has, `null` where they could not be listed. */
export type Listing = { check: Check; files: string[] | null };

export type Narrowed = {
  /** What each check is to run when selection is on. */
  checks: { check: string; files: SelectedFile[] | null; narrowed: boolean }[];
  fallbackReasons: string[];
};

const everything = (listings: Listing[], why: string[]): Narrowed => ({
  checks: listings.map(({ check, files }) => ({ check: check.id, files: files?.map((path) => ({ path, reason: "fallback-full-run" })) ?? null, narrowed: false })),
  fallbackReasons: why,
});

/** The deepest package that holds `path`. */
const ownerOf = (path: string, packages: PackageDir[]): PackageDir | undefined => packages
  .filter(({ dir }) => dir === "." || path.startsWith(`${dir}/`))
  .sort((one, other) => other.dir.length - one.dir.length)[0];

/** The packages that depend on `name` through their manifests, at any depth. */
function dependentsOf(name: string, packages: PackageDir[], found = new Set<string>()): Set<string> {
  for (const { dir, manifest } of packages) {
    const declared = { ...manifest.dependencies, ...manifest.devDependencies, ...manifest.peerDependencies, ...manifest.optionalDependencies };
    if (found.has(dir) || !Object.hasOwn(declared, name)) continue;
    found.add(dir);
    if (manifest.name !== undefined) dependentsOf(manifest.name, packages, found);
  }
  return found;
}

/** Whether the text names the file by its name without the extension, after a `/` or a quote: a script it starts, a built file it reads. */
function names(text: string, changed: string): boolean {
  const stem = basename(changed, extname(changed)).replaceAll(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`["'\`/]${stem}(?![\\w-])`).test(text);
}

/** Why each test file is selected: the first reason given for it stays. */
type Reasons = Map<string, string>;
const add = (reasons: Reasons, paths: string[], reason: string): void => {
  for (const path of paths) if (!reasons.has(path)) reasons.set(path, reason);
};

/** What rstest's graph says of one check, into `reasons`; the changed files it reaches a test from are added to `reached`. */
function byGraph(selector: Selector, check: Check, { root, env, changed, mergeBase }: Seen & { mergeBase: string }, reached: Set<string>): Reasons {
  const reasons: Reasons = new Map();
  for (const path of changed) {
    const tests = selector.related(check, { root, env }, path);
    if (tests.length > 0) reached.add(path);
    add(reasons, tests, `reaches:${path}`);
  }
  add(reasons, selector.changed(check, { root, env }, mergeBase), "rstest-changed");
  return reasons;
}

/** What the graph does not see, over every test file of one check. */
function addBeyondGraph(reasons: Reasons, tests: string[], { root, changed, settings }: Seen, packages: PackageDir[]): void {
  const texts = tests.map((path) => ({ path, text: readFileSync(join(root, path), "utf8") }));
  for (const file of changed) add(reasons, texts.filter(({ text }) => names(text, file)).map(({ path }) => path), `names:${file}`);
  for (const file of changed) {
    const name = ownerOf(file, packages)?.manifest.name;
    if (name === undefined) continue;
    const dependents = dependentsOf(name, packages);
    add(reasons, tests.filter((path) => dependents.has(ownerOf(path, packages)?.dir ?? "")), `depends-on:${name}`);
  }
  for (const glob of settings.always) add(reasons, tests.filter((path) => matchesGlob(path, glob)), `always:${glob}`);
}

type Asked = { listing: Listing; selector: Selector | undefined; reasons: Reasons };

function askAll(seen: Seen & { mergeBase: string }, listings: Listing[], providers: Provider[], packages: PackageDir[]): { asked: Asked[]; reached: Set<string> } {
  const reached = new Set<string>();
  const asked = listings.map((listing) => {
    const { check, files } = listing;
    const selector = providers.find(({ id }) => id === check.provider)?.selector;
    if (selector === undefined) return { listing, selector, reasons: new Map<string, string>() };
    if (files === null) throw new Error(`the test files of ${check.id} are not known`);
    const reasons = byGraph(selector, check, seen, reached);
    addBeyondGraph(reasons, files, seen, packages);
    return { listing, selector, reasons };
  });
  return { asked, reached };
}

/** The choice for one check: all its tests where its suite cannot take a choice. */
function chosenFor({ listing: { check, files }, selector, reasons }: Asked, root: string): { files: SelectedFile[] | null; fallback?: string } {
  const all = files?.map((path) => ({ path, reason: "fallback-full-run" })) ?? null;
  if (selector === undefined) return { files: all, fallback: `provider-cannot-select:${check.id}` };
  if (!selector.narrows(check, root)) return { files: all, fallback: `script-cannot-select:${check.id}` };
  return { files: (files ?? []).flatMap((path) => { const reason = reasons.get(path); return reason === undefined ? [] : [{ path, reason }]; }) };
}

/** The configs and what they import by path, which rstest's graph of the tests does not hold. */
function configFiles(root: string, checks: Check[]): Set<string> {
  const found = new Set(checks.flatMap(({ config }) => (config === null ? [] : [join(root, config)])));
  // A set yields what is added to it while it is read, so this walks the whole of each config's imports.
  for (const file of found) localImports(file).forEach((next) => found.add(next));
  return new Set([...found].map((file) => relative(root, file)));
}

/** Why everything runs, known without asking rstest; undefined where it has to be asked. */
function widenedUnasked({ changes, changed, root }: Seen, checks: Check[]): string[] | undefined {
  if ("unknown" in changes) return [changes.unknown];
  const configs = configFiles(root, checks);
  const wide = changed.filter((path) => WIDENS.test(path) || configs.has(path)).map((path) => `widens:${path}`);
  if (wide.length > 0) return wide;
  return changed.length > MOST_FILES ? ["too-many-files"] : undefined;
}

/** What `narrow` is going to ask rstest of each check, besides its test files. */
export function asksOf(seen: Seen, checks: Check[]): { paths: string[]; base?: string } {
  const { changes, changed } = seen;
  if ("unknown" in changes || nothingToRun(seen) !== undefined || widenedUnasked(seen, checks) !== undefined) return { paths: [] };
  return { paths: changed, base: changes.mergeBase };
}

/** Which tests of each check the change needs. */
export function narrow(seen: Seen, listings: Listing[], providers: Provider[], packages: PackageDir[]): Narrowed {
  const { changes } = seen;
  if (nothingToRun(seen) !== undefined) return { checks: listings.map(({ check }) => ({ check: check.id, files: [], narrowed: true })), fallbackReasons: [] };
  const wide = widenedUnasked(seen, listings.map(({ check }) => check));
  if (wide !== undefined || "unknown" in changes) return everything(listings, wide ?? []);
  let answers: ReturnType<typeof askAll>;
  try {
    answers = askAll({ ...seen, mergeBase: changes.mergeBase }, listings, providers, packages);
  } catch {
    return everything(listings, ["selection-failed"]);
  }
  const unreached = seen.changed.filter((path) => !answers.reached.has(path)).map((path) => `not-reached:${path}`);
  if (unreached.length > 0) return everything(listings, unreached);
  const chosen = answers.asked.map((one) => ({ check: one.listing.check.id, ...chosenFor(one, seen.root) }));
  return {
    checks: chosen.map(({ check, files, fallback }) => ({ check, files, narrowed: fallback === undefined })),
    fallbackReasons: chosen.flatMap(({ fallback }) => fallback ?? []).sort(),
  };
}

/** A check with what it would run whole, as its provider's plan lists it. */
export type Listed = Selection & { of: Check };

export type Choice = {
  /** What each check is to run. */
  selected: Selection[];
  fallbackReasons: string[];
  ignored: Exclusion[];
  selection?: SelectionReport;
  /** Why no suite is to run at all. */
  skip?: "nothing-changed" | "no-test-selected";
  /** The files of each check that is to run only part of its suite. */
  only: Map<string, string[]>;
};

const whole = (listed: Listed[]): Selection[] => listed.map(({ check, files, reason }) => ({ check, files, reason }));

/** Everything, for a full run and for a plan that may not ask rstest. */
export const unchosen = (listed: Listed[], fallbackReasons: string[] = []): Choice =>
  ({ selected: whole(listed), fallbackReasons, ignored: [], only: new Map() });

/** What `--changed` runs: everything beside what it would have chosen in shadow mode, and the choice itself once `on`. */
export function choose(seen: Seen, listed: Listed[], providers: Provider[], packages: PackageDir[]): Choice {
  const { changes, ignored, settings: { mode } } = seen;
  const narrowed = narrow(seen, listed.map(({ of, files }) => ({ check: of, files: files?.map(({ path }) => path) ?? null })), providers, packages);
  const wouldSelect = narrowed.checks.map(({ check, files, narrowed: part }) => ({ check, files, reason: part ? "changed-selection" : "fallback-full-run" }));
  const selection: SelectionReport = { mode, mergeBase: "unknown" in changes ? null : changes.mergeBase, wouldSelect };
  if (mode === "shadow") {
    return { selected: whole(listed), fallbackReasons: [...narrowed.fallbackReasons, "selection-in-shadow"], ignored, selection, only: new Map() };
  }
  const none = narrowed.checks.every(({ files, narrowed: part }) => part && files?.length === 0);
  const empty = "unknown" in changes || changes.files.length === 0 ? "nothing-changed" : "no-test-selected";
  return {
    selected: wouldSelect,
    fallbackReasons: narrowed.fallbackReasons,
    ignored,
    selection,
    skip: none && listed.length > 0 ? empty : undefined,
    only: new Map(narrowed.checks.flatMap(({ check, files, narrowed: part }) => (part ? [[check, (files ?? []).map(({ path }) => path)] as const] : []))),
  };
}
