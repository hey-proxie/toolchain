/** The three commands that only read (HEY-683): each returns one document, and what it cannot read is in it, never thrown. */
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { SCHEMA_VERSION, type Exclusion, type Kind, type Problem, type ProblemCode, type Selection, type VerificationDocument, type Check } from "./document.ts";
import type { Discovered, Provider, Scope } from "./provider.ts";
import { redact, type Env } from "./redact.ts";
import { hasRevision, repositoryOf } from "./repository.ts";
import { choose, seenBy, unchosen, type Choice, type Listed, type Mode } from "./selection.ts";
import { selectionSettings, type SelectionSettings } from "./settings.ts";
import { combineStatus, type Status } from "./status.ts";
import { listFiles, packageDirs, readJson, type PackageDir } from "./tree.ts";

export type Request = { root: string; version: string; providers: Provider[]; env: Env };
export type PlanRequest = Request & { mode: Mode; base?: string; trustConfig: boolean };

/** What each problem makes of the answer that holds it: what is missing or broken on this machine, or what the repository asks for. */
const STATUS_OF: Partial<Record<ProblemCode, Status>> = {
  TOOL_MISSING: "infrastructure-error",
  VERSION_UNSUPPORTED: "infrastructure-error",
  LIST_FAILED: "infrastructure-error",
  UNREADABLE_REPOSITORY: "infrastructure-error",
  USAGE: "infrastructure-error",
};

const statusOfProblems = (problems: Problem[]): Status =>
  combineStatus([{ status: "pass" }, ...problems.map(({ code }) => ({ status: STATUS_OF[code] ?? "refused" }))]);

type Found = Discovered & { name?: string; exclusions: Exclusion[]; files: string[]; packages: PackageDir[]; settings: SelectionSettings };

function overridesOf(root: string): Record<string, unknown> {
  return existsSync(join(root, "toolchain.config.json")) ? readJson(root, "toolchain.config.json") as Record<string, unknown> : {};
}

export function discover({ root, providers }: Request): Found {
  const files = listFiles(root);
  const { packages, unreadable } = packageDirs(root, files);
  const scope: Scope = { root, files, packages, overrides: overridesOf(root) };
  const found = providers.map((provider) => provider.discover(scope));
  const { settings, problems } = selectionSettings(scope.overrides);
  return {
    files,
    packages: scope.packages,
    settings,
    name: scope.packages.find(({ dir }) => dir === ".")?.manifest.name,
    checks: found.flatMap(({ checks }) => checks),
    configuration: found.flatMap(({ configuration }) => configuration),
    problems: [...problems, ...found.flatMap((one) => one.problems)],
    unmanaged: found.flatMap(({ unmanaged = [] }) => unmanaged),
    exclusions: unreadable.map((path) => ({ path, reason: "unreadable-manifest" })),
  };
}

type Body = Partial<VerificationDocument> & { problems: Problem[] };

/** Discover, build the kind's own fields, and put them in the envelope. A repository that cannot be read is an answer too. */
function answer(kind: Kind, request: Request, build: (found: Found) => Body): VerificationDocument {
  const root = resolve(request.root);
  let found: Found | undefined;
  let body: Body;
  try {
    found = discover({ ...request, root });
    body = build(found);
  } catch (cause) {
    const message = (cause instanceof Error ? cause.message : String(cause)).replaceAll(`${root}/`, "").replaceAll(root, ".");
    body = { problems: [{ code: "UNREADABLE_REPOSITORY", message }] };
  }
  return redact({
    schemaVersion: SCHEMA_VERSION,
    kind,
    toolchain: { version: request.version },
    repository: repositoryOf(root, found?.name),
    configuration: found?.configuration ?? [],
    status: statusOfProblems(body.problems),
    ...body,
  }, request.env);
}

/** A wrong command line of a known command is answered with its own document, so that a `--json` reader always gets one. */
export const misused = (request: Request, kind: Kind, messages: string[]): VerificationDocument =>
  answer(kind, { ...request, providers: [] }, () => ({ problems: messages.map((message) => ({ code: "USAGE", message })) }));

export const capabilities = (request: Request): VerificationDocument =>
  answer("capabilities", request, ({ checks, unmanaged, exclusions, problems }) => ({ checks, unmanaged, exclusions, problems }));

export const doctor = (request: Request): VerificationDocument =>
  answer("doctor", request, ({ checks, exclusions, problems }) => {
    const found = checks.flatMap((check) => request.providers.find(({ id }) => id === check.provider)?.doctor(check, { root: resolve(request.root) }) ?? []);
    const all = [...problems, ...found];
    if (checks.length === 0 && all.length === 0) {
      return { checks, exclusions, problems: all, status: "skipped", reason: "no check was found, so there is nothing to examine" };
    }
    return { checks, exclusions, problems: all };
  });

/**
 * A root config with `projects` lists its members' files, and a member's own check lists them again. The first check keeps a file, and the
 * exclusion says which one has it.
 */
function listedOnce(selected: Selection[]): { selected: Selection[]; repeated: Exclusion[] } {
  const owner = new Map<string, string>();
  const repeated: Exclusion[] = [];
  const kept = selected.map((selection) => {
    const files = selection.files?.filter(({ path }) => {
      const first = owner.get(path);
      if (first !== undefined) repeated.push({ path, reason: `listed-by:${first}` });
      else owner.set(path, selection.check);
      return first === undefined;
    }) ?? null;
    return { ...selection, files };
  });
  return { selected: kept, repeated };
}

const NOTHING_TO_CHECK: Problem = { code: "NOTHING_TO_CHECK", message: "no check was found, so nothing would be verified" };

const providerOf = (providers: Provider[], id: string): Provider => providers.find((provider) => provider.id === id) as Provider;

/** Every file each check would run whole. */
export function listedFor(checks: Check[], { providers, env }: Request, root: string, { trusted, reason }: { trusted: boolean; reason: string }): (Listed & { problem?: Problem })[] {
  return checks.map((check) => {
    const { files, reason: why, problem } = providerOf(providers, check.provider).plan(check, { root, env, trustConfig: trusted, reason });
    return { of: check, check: check.id, files, reason: why, problem };
  });
}

type Chooser = Pick<Found, "files" | "packages" | "settings">;

/** What `--changed` makes of the listed checks. */
export function chosenBy(request: PlanRequest, listed: Listed[], { files, packages, settings }: Chooser): Choice {
  const seen = seenBy({ root: resolve(request.root), env: request.env, base: request.base, settings, files });
  return choose(seen, listed, request.providers, packages);
}

/** A plan chooses only when it may ask rstest, which runs the config. */
function planned(request: PlanRequest, listed: Listed[], { trusted, found }: { trusted: boolean; found: Found }): Choice {
  if (request.mode === "full") return unchosen(listed);
  if (trusted) return chosenBy(request, listed, found);
  return unchosen(listed, request.trustConfig ? [] : ["config-not-trusted"]);
}

export const plan = (request: PlanRequest): VerificationDocument =>
  answer("plan", request, (found) => {
    const { checks, unmanaged, problems, exclusions } = found;
    const { mode, base, trustConfig } = request;
    const root = resolve(request.root);
    const missingBase = base !== undefined && !hasRevision(root, base);
    // A repository the problems already refuse is not listed: its config is not run for an answer that is red anyway.
    const trusted = trustConfig && problems.length === 0 && !missingBase;
    const listed = listedFor(checks, request, root, { trusted, reason: mode === "full" ? "full-run" : "fallback-full-run" });
    const choice = planned(request, listed, { trusted, found });
    const { selected, repeated } = listedOnce(choice.selected);
    const empty = checks.length === 0 || listed.every(({ files }) => files?.length === 0);
    const all = [
      ...problems,
      ...(missingBase ? [{ code: "BASE_NOT_FOUND" as const, message: `${base} is not a commit here`, command: "git fetch origin" }] : []),
      ...listed.flatMap(({ problem }) => problem ?? []),
      ...(empty && problems.length === 0 ? [NOTHING_TO_CHECK] : []),
    ];
    return {
      mode,
      base: base ?? null,
      checks,
      unmanaged,
      selected,
      exclusions: [...exclusions, ...repeated, ...choice.ignored],
      fallbackReasons: choice.fallbackReasons,
      selection: choice.selection,
      problems: all,
      ...(choice.skip !== undefined && all.length === 0 ? { status: "skipped" as const, reason: choice.skip } : {}),
    };
  });
