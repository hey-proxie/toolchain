/** The three commands that only read (HEY-683): each returns one document, and what it cannot read is in it, never thrown. */
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { SCHEMA_VERSION, type Kind, type Problem, type ProblemCode, type VerificationDocument } from "./document.ts";
import type { Discovered, Provider, Scope } from "./provider.ts";
import { redact, type Env } from "./redact.ts";
import { hasRevision, repositoryOf } from "./repository.ts";
import { selectionFor, type Mode } from "./selection.ts";
import { combineStatus, type Status } from "./status.ts";
import { listFiles, packageDirs, readJson } from "./tree.ts";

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

export const statusOfProblems = (problems: Problem[]): Status =>
  combineStatus([{ status: "pass" }, ...problems.map(({ code }) => ({ status: STATUS_OF[code] ?? "refused" }))]);

type Found = Discovered & { name?: string };

function overridesOf(root: string): Record<string, unknown> {
  return existsSync(join(root, "toolchain.config.json")) ? readJson(root, "toolchain.config.json") as Record<string, unknown> : {};
}

function discover({ root, providers }: Request): Found {
  const files = listFiles(root);
  const scope: Scope = { root, files, packages: packageDirs(root, files), overrides: overridesOf(root) };
  const found = providers.map((provider) => provider.discover(scope));
  return {
    name: scope.packages.find(({ dir }) => dir === ".")?.manifest.name,
    checks: found.flatMap(({ checks }) => checks),
    configuration: found.flatMap(({ configuration }) => configuration),
    problems: found.flatMap(({ problems }) => problems),
    unmanaged: found.flatMap(({ unmanaged = [] }) => unmanaged),
    exclusions: found.flatMap(({ exclusions = [] }) => exclusions),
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

export const capabilities = (request: Request): VerificationDocument =>
  answer("capabilities", request, ({ checks, unmanaged, problems }) => ({ checks, unmanaged, problems }));

export const doctor = (request: Request): VerificationDocument =>
  answer("doctor", request, ({ checks, problems }) => {
    const found = checks.flatMap((check) => request.providers.find(({ id }) => id === check.provider)?.doctor(check, { root: resolve(request.root) }) ?? []);
    const all = [...problems, ...found];
    if (checks.length === 0 && all.length === 0) return { checks, problems: all, status: "skipped", reason: "no check was found, so there is nothing to examine" };
    return { checks, problems: all };
  });

const NOTHING_TO_CHECK: Problem = { code: "NOTHING_TO_CHECK", message: "no check was found, so nothing would be verified" };

export const plan = (request: PlanRequest): VerificationDocument =>
  answer("plan", request, ({ checks, unmanaged, problems, exclusions }) => {
    const { mode, base, trustConfig, env } = request;
    const root = resolve(request.root);
    const { reason, fallbackReasons } = selectionFor(mode);
    const missingBase = base !== undefined && !hasRevision(root, base);
    // A repository the problems already refuse is not listed: its config is not run for an answer that is red anyway.
    const trusted = trustConfig && problems.length === 0 && !missingBase;
    const listed = checks.map((check) => {
      const provider = request.providers.find(({ id }) => id === check.provider) as Provider;
      return { check: check.id, ...provider.plan(check, { root, env, trustConfig: trusted, reason }) };
    });
    const selected = listed.map(({ check, files, reason: why }) => ({ check, files, reason: why }));
    const empty = checks.length === 0 || selected.every(({ files }) => files?.length === 0);
    return {
      mode,
      base: base ?? null,
      checks,
      unmanaged,
      selected,
      exclusions,
      fallbackReasons,
      problems: [
        ...problems,
        ...(missingBase ? [{ code: "BASE_NOT_FOUND" as const, message: `${base} is not a commit here`, command: "git fetch origin" }] : []),
        ...listed.flatMap(({ problem }) => problem ?? []),
        ...(empty && problems.length === 0 ? [NOTHING_TO_CHECK] : []),
      ],
    };
  });
