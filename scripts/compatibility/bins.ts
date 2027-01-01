/**
 * EACH BIN THROUGH ITS INSTALLED LINK (HEY-682), on a fixture it passes, one it refuses and a flag it does not know, with the exit code and a line
 * it must print. The fixtures are text here, so this repository's own typecheck, lint and ratchet do not read them as its sources.
 */
import assert from "node:assert/strict";
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Sandbox } from "./sandbox.ts";

export type Step = { args: string[]; status: number; says: RegExp; before?: (root: string) => void };
export type BinCase = { bin: string; fixture: string; files: Record<string, string>; steps: Step[] };

const json = (value: object): string => `${JSON.stringify(value, null, 2)}\n`;
const workflow = (limit: string): string => `name: ci
on:
  pull_request:
concurrency:
  group: ci-\${{ github.ref }}
  cancel-in-progress: true
jobs:
  checks:
    runs-on: ubuntu-latest
${limit}    steps:
      - run: "true"
`;

const OWNER_REPOSITORY = "example-org@100000001/widget@200000002";
const policy = (subject: string, extra: string[], permissions: string[]): string => [
  "issuer: https://token.actions.githubusercontent.com",
  `${subject}: repo:${OWNER_REPOSITORY}:ref:refs/heads/main`,
  "claim_pattern:",
  "  job_workflow_ref: example-org/widget/\\.github/workflows/dependabot-auto\\.yml@refs/heads/main",
  "  event_name: workflow_run",
  ...extra,
  "permissions:",
  ...permissions,
  "",
].join("\n");

const DEPENDABOT_FILES = {
  "package.json": json({ name: "widget", private: true }),
  // What `dependabot-auto.yml` hands an approved pull request to.
  ".github/workflows/auto-arm.yml": 'name: auto-arm\non: { workflow_dispatch: {} }\njobs:\n  arm-approved:\n    runs-on: ubuntu-latest\n    steps: [{ run: "true" }]\n',
  ".github/chainguard/dependabot-approve.sts.yaml": policy("subject", ['  actor_id: "49699333"', "  actor: dependabot\\[bot\\]"], ["  pull_requests: write"]),
  ".github/chainguard/dependabot-guard.sts.yaml": policy("subject_pattern", [], ["  pull_requests: write", "  actions: write"]),
};

const unknownFlag = (says: RegExp): Step => ({ args: ["--no-such-flag"], status: 2, says });

/** The generated file is compared with the stored copy, then made to drift. */
function dependabotCase(expected: string): BinCase {
  const sameAsStored = (root: string): void =>
    assert.equal(readFileSync(join(root, ".github/dependabot.yml"), "utf8"), expected, "the generated dependabot.yml is not the stored copy");
  return {
    bin: "dependabot-config",
    fixture: "dependabot",
    files: DEPENDABOT_FILES,
    steps: [
      { args: ["--write"], status: 0, says: /dependabot-config: wrote / },
      { args: ["--check"], status: 0, says: /dependabot-config: ok/, before: sameAsStored },
      { args: ["--check"], status: 1, says: /FAIL \.github\/dependabot\.yml drifted/, before: (root) => appendFileSync(join(root, ".github/dependabot.yml"), "# by hand\n") },
      unknownFlag(/unknown argument --no-such-flag/),
    ],
  };
}

export function binCases({ expectedDependabot }: { expectedDependabot: string }): BinCase[] {
  return [
    {
      bin: "layout-check", fixture: "single", files: { "package.json": json({ name: "single" }) },
      steps: [{ args: [], status: 0, says: /layout-check: ok/ }, unknownFlag(/cannot read --no-such-flag/)],
    },
    {
      bin: "layout-check", fixture: "workspace-of-one",
      files: { "package.json": json({ name: "root", private: true, workspaces: ["packages/*"] }), "packages/only/package.json": json({ name: "only", version: "1.0.0" }) },
      steps: [{ args: [], status: 1, says: /layout-check: FAIL/ }],
    },
    {
      bin: "workflow-check", fixture: "limited", files: { ".github/workflows/ci.yml": workflow("    timeout-minutes: 5\n") },
      steps: [{ args: [], status: 0, says: /workflow-check: ok/ }, unknownFlag(/unknown or incomplete argument --no-such-flag/)],
    },
    {
      bin: "workflow-check", fixture: "unlimited", files: { ".github/workflows/ci.yml": workflow("") },
      steps: [{ args: [], status: 1, says: /timeout-minutes/ }],
    },
    {
      // It lists what it finds and never fails a build for it; only what it cannot read is red.
      bin: "boundary-check", fixture: "crossing", files: { "src/a.ts": 'import "../../other-repository/src/b.ts";\n' },
      steps: [{ args: [], status: 0, says: /cross-repo-import/ }, { args: ["--baseline=absent.json"], status: 2, says: /boundary-check: cannot read/ }, unknownFlag(/unknown argument --no-such-flag/)],
    },
    {
      bin: "js-to-ts", fixture: "clean-source",
      files: { "src/a.js": "export const one = 1;\n", "tsconfig.json": json({ compilerOptions: { module: "NodeNext", strict: true, noEmit: true }, include: ["src"] }) },
      steps: [{ args: ["--dry-run"], status: 0, says: /would rename 1 file/ }, unknownFlag(/unknown flag --no-such-flag/)],
    },
    {
      bin: "js-to-ts", fixture: "residue",
      files: { "src/a.js": "export const one = 1;\none.toUpperCase();\n", "tsconfig.json": json({ compilerOptions: { module: "NodeNext", strict: true, noEmit: true }, include: ["src"] }) },
      steps: [{ args: [], status: 1, says: /residue src\/a\.ts/ }],
    },
    {
      bin: "toolchain", fixture: "no-check", files: { "package.json": json({ name: "website", private: true }) },
      steps: [
        { args: ["capabilities", "--json"], status: 0, says: /"status": "pass"/ },
        { args: ["check", "--plan", "--full"], status: 1, says: /NOTHING_TO_CHECK/ },
        { args: ["doctor", "--no-such-flag"], status: 2, says: /unknown or incomplete argument --no-such-flag/ },
      ],
    },
    dependabotCase(expectedDependabot),
  ];
}

function writeFixture(root: string, files: Record<string, string>): void {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
}

function runCase(sandbox: Sandbox, consumer: string, { bin, fixture, files, steps }: BinCase): void {
  const root = sandbox.dir(`bin-${bin}-${fixture}`);
  writeFixture(root, files);
  for (const { args, status, says, before } of steps) {
    before?.(root);
    const ran = sandbox.attempt(join(consumer, "node_modules/.bin", bin), args, { cwd: root });
    const command = [bin, ...args].join(" ");
    assert.equal(ran.status, status, `\`${command}\` in the ${fixture} fixture exited ${ran.status}, not ${status}:\n${ran.output}`);
    assert.match(ran.output, says, `\`${command}\` in the ${fixture} fixture`);
  }
}

/** Every bin of the installed manifest has a case, so a new bin is red here until it has one. */
export function runBins(sandbox: Sandbox, consumer: string, cases: { bins: string[]; cases: BinCase[] }): string {
  assert.deepEqual([...new Set(cases.cases.map(({ bin }) => bin))].sort(), [...cases.bins].sort(), "the bins with a case are not the bins of the package");
  for (const one of cases.cases) runCase(sandbox, consumer, one);
  const steps = cases.cases.flatMap((one) => one.steps);
  return `bins: ${cases.bins.length} ran through their installed links, ${steps.length} runs with the expected exit codes`;
}
