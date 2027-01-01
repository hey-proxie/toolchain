/** HEY-685: ci's `checks` job builds once. A script of package.json that builds again by itself, or through its `pre` script, costs that build a second time. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parse } from "yaml";

const read = (path: string): string => readFileSync(new URL(path, import.meta.url), "utf8");
const steps = (parse(read("../.github/workflows/ci.yml")) as { jobs: { checks: { steps: { run?: string }[] } } }).jobs.checks.steps;
const scripts = (JSON.parse(read("../package.json")) as { scripts: Record<string, string> }).scripts;

const builds = (script: string): boolean => /\b(rslib|pnpm run) build\b/.test(`${scripts[`pre${script}`] ?? ""} ${scripts[script]}`);

test("after the build, no step of `checks` runs a script that builds again, but pack-check, which has to", () => {
  assert.ok(["test", "typecheck", "consumer-check"].every(builds), "positive control: these scripts build for a person at a keyboard");
  const runs = steps.flatMap((step) => (step.run === undefined ? [] : [step.run]));
  const after = runs.slice(runs.indexOf("pnpm run build") + 1);
  const called = after.flatMap((run) => /^pnpm (?:run )?([\w:-]+)/.exec(run)?.[1] ?? []).filter((script) => script in scripts);
  assert.deepEqual(called.filter(builds), []);
  for (const step of ["pnpm run pack-check", "pnpm exec tsc --noEmit", "pnpm exec rstest run", "pnpm exec tsx scripts/clean-consumer.ts"]) {
    assert.ok(after.includes(step), `${step} is no longer a step`);
  }
});
