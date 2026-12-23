/**
 * EVERY JOB OF EVERY WORKFLOW HERE HAS A TIME LIMIT (HEY-278). A job with no `timeout-minutes` may run for GitHub's default of 6 hours, and a repository
 * that calls `changeset-required.yml`, `release-per-merge.yml` or `auto-arm.yml` cannot limit it from outside: GitHub refuses the key beside `uses:`.
 * A limit is about three times the job's usual duration, rounded up to 5 minutes. A new workflow file is covered without an edit here.
 *
 * The check is a function over the parsed files that returns what is wrong, so it is also run on copies with exactly the thing it checks broken.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";
import { generateDependabotAuto } from "./dependabot-auto.ts";

interface Job { uses?: string; "timeout-minutes"?: unknown }
interface Workflow { jobs: Record<string, Job> }
/** The parsed workflows, by file name. */
type Workflows = Record<string, Workflow>;

const WORKFLOWS_DIR = fileURLToPath(new URL("../.github/workflows/", import.meta.url));
const MAX_MINUTES = 60;

/** The jobs that call a reusable workflow of this repository, whose own jobs hold the limits. */
const LIMITED_WHERE_CALLED: readonly string[] = ["ci.yml: changeset", "release.yml: release"];

const real: Workflows = Object.fromEntries(readdirSync(WORKFLOWS_DIR).filter((file) => /\.ya?ml$/.test(file))
  .map((file) => [file, parse(readFileSync(`${WORKFLOWS_DIR}${file}`, "utf8")) as Workflow]));

function limitProblems(workflows: Workflows): string[] {
  return Object.entries(workflows).flatMap(([file, { jobs }]) => Object.entries(jobs).flatMap(([job, definition]) => problemOf(`${file}: ${job}`, definition) ?? []));
}

/** What is wrong with the limit of the job `name`, or null. */
function problemOf(name: string, { uses, "timeout-minutes": minutes }: Job): string | null {
  if (uses !== undefined) return LIMITED_WHERE_CALLED.includes(name) ? null : `${name} calls ${uses}, which must limit its own jobs: check that it does, then name the job in LIMITED_WHERE_CALLED`;
  if (minutes === undefined) return `${name} has no timeout-minutes, so GitHub lets it run for 6 hours`;
  return isLimit(minutes) ? null : `${name} has timeout-minutes ${JSON.stringify(minutes)}, not a whole number from 1 to ${MAX_MINUTES}`;
}

function isLimit(minutes: unknown): boolean {
  return Number.isInteger(minutes) && Number(minutes) >= 1 && Number(minutes) <= MAX_MINUTES;
}

/** The problems of the real workflows with the job `checks` of `ci.yml` given `limit`. */
function problemsWithChecksLimit(limit: unknown): string[] {
  const copy = structuredClone(real);
  copy["ci.yml"].jobs.checks["timeout-minutes"] = limit;
  return limitProblems(copy);
}

test("every job of every workflow has a time limit", () => {
  assert.ok(Object.keys(real).length > 1, "no workflow was read");
  assert.deepEqual(limitProblems(real), []);
});

test("every job of the generated dependabot-auto.yml has a time limit, so every repository that writes it gets one", () => {
  const generated = parse(generateDependabotAuto()) as Workflow;
  assert.deepEqual(Object.keys(generated.jobs), ["approve", "withdraw", "red"]);
  assert.deepEqual(limitProblems({ "dependabot-auto.yml": generated }), []);
});

test("a job with no limit is named, with its workflow", () => {
  const copy = structuredClone(real);
  delete copy["ci.yml"].jobs.checks["timeout-minutes"];
  assert.deepEqual(limitProblems(copy), ["ci.yml: checks has no timeout-minutes, so GitHub lets it run for 6 hours"]);
});

test("a limit that is not a whole number from 1 to 60 is refused", () => {
  for (const limit of [0, 360, 1.5, "15"]) assert.match(problemsWithChecksLimit(limit).join("\n"), /^ci\.yml: checks has timeout-minutes .* not a whole number from 1 to 60$/, String(limit));
  assert.deepEqual(problemsWithChecksLimit(MAX_MINUTES), []);
});

test("a job that calls a reusable workflow is refused until it is named here", () => {
  const copy = structuredClone(real);
  copy["ci.yml"].jobs.another = { uses: "./.github/workflows/other.yml" };
  assert.match(limitProblems(copy).join("\n"), /^ci\.yml: another calls /);
});
