/** HEY-685: ci's `checks` job builds once. A script of package.json that builds again by itself, or through its `pre` script, costs that build a second time. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parse } from "yaml";

const read = (path: string): string => readFileSync(new URL(path, import.meta.url), "utf8");
const steps = (parse(read("../.github/workflows/ci.yml")) as { jobs: { checks: { steps: { run?: string }[] } } }).jobs.checks.steps;
const scripts = (JSON.parse(read("../package.json")) as { scripts: Record<string, string> }).scripts;

/** A command that builds by what it says; `pnpm build` is `pnpm run build`. */
const BUILDING = /\brslib( build)?\b|\bpnpm (run )?build\b/;
const builds = (script: string): boolean => BUILDING.test(`${scripts[`pre${script}`] ?? ""} ${scripts[script]}`);

/** Whether a line of a step builds: by what it says, or through the script of package.json it runs (`pnpm t` is `pnpm test`). */
function rebuilds(line: string): boolean {
  const called = /\bpnpm (?:run )?([\w:-]+)/.exec(line)?.[1];
  const script = called === "t" ? "test" : called;
  return BUILDING.test(line) || (script !== undefined && script in scripts && builds(script));
}

test("a line that builds is told from one that does not", () => {
  for (const line of ["pnpm test", "pnpm t", "pnpm run typecheck", "pnpm build", "pnpm exec rslib build"]) assert.ok(rebuilds(line), line);
  for (const line of ["pnpm run lint", "pnpm exec rstest run", "node dist/layout-check.mjs"]) assert.ok(!rebuilds(line), line);
});

test("after the build, no step of `checks` runs a script that builds again, but pack-check, which has to", () => {
  assert.ok(["test", "typecheck", "consumer-check"].every(builds), "positive control: these scripts build for a person at a keyboard");
  const lines = steps.flatMap((step) => step.run?.split("\n") ?? []);
  const built = lines.indexOf("pnpm run build");
  assert.ok(built >= 0, "the job's one build is no longer a step");
  const after = lines.slice(built + 1);
  // `pack-check` runs `prepack` by itself: it has to build from nothing.
  assert.deepEqual(after.filter(rebuilds), []);
  for (const step of ["pnpm run pack-check", "pnpm exec tsc --noEmit", "pnpm exec rstest run", "pnpm exec tsx scripts/clean-consumer.ts"]) {
    assert.ok(after.includes(step), `${step} is no longer a step`);
  }
});
