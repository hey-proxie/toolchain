import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parse } from "yaml";
import { declareModule, TYPE_STRIPPING_ENV } from "./node-with-types.ts";

// THE RELEASE WORKFLOW IS READ AS YAML, never as words (a11ign/a11ign#3713): a comment that explains why there is no `workflow_dispatch`
// would match a search for it, and a key moved under a different parent would pass one. `refusals` returns the name of every property the
// file breaks, so one assertion reads a whole file and a mutation names the property it broke.

type Step = { uses?: string; run?: string; if?: string; with?: Record<string, unknown> };
type Job = {
  needs?: string | string[];
  if?: string;
  uses?: string;
  with?: Record<string, unknown>;
  permissions?: Record<string, string>;
  environment?: string;
  concurrency?: { group?: string; "cancel-in-progress"?: boolean };
  steps?: Step[];
};
type Workflow = { on?: Record<string, { branches?: string[] }>; jobs?: Record<string, Job> };

const REUSABLE = /^hey-proxie\/toolchain\/\.github\/workflows\/release-per-merge\.yml@[0-9a-f]{40}$/;
// What opens a branch or a pull request from a workflow: the action's own inputs, the permission, the CLI, or a push that is not of tags.
const BRANCH_WRITING_RUN = /gh pr create|git (checkout|switch) +-[bBcC]\b|git push(?!.*--tags)/;
const PULL_REQUEST_INPUTS = ["pr-title", "commit-message", "version-script", "branch"];

const jobsOf = (workflow: Workflow): Job[] => Object.values(workflow.jobs ?? {});
const stepsOf = (workflow: Workflow): Step[] => jobsOf(workflow).flatMap((job) => job.steps ?? []);
const NOTICE_TITLE = "npm publishing is not set up";
const gateRun = (workflow: Workflow): string => (workflow.jobs?.["npm-ready"]?.steps ?? []).map((step) => step.run ?? "").join("\n");

const callers = (workflow: Workflow): Job[] => jobsOf(workflow).filter((job) => REUSABLE.test(job.uses ?? ""));

function createsABranchOrPullRequest(workflow: Workflow): boolean {
  const asksForOne = stepsOf(workflow).some(
    (step) =>
      /create-pull-request|^changesets\/action/.test(step.uses ?? "") ||
      BRANCH_WRITING_RUN.test(step.run ?? "") ||
      PULL_REQUEST_INPUTS.some((input) => step.with && input in step.with),
  );
  return asksForOne || jobsOf(workflow).some((job) => job.permissions?.["pull-requests"] === "write");
}

const PROPERTIES: { name: string; holds: (workflow: Workflow, text: string) => boolean }[] = [
  { name: "calls the reusable per-merge workflow, pinned by full sha", holds: (w) => callers(w).length > 0 },
  { name: "has no changesets/action step", holds: (w) => !stepsOf(w).some((step) => (step.uses ?? "").startsWith("changesets/action")) },
  { name: "has no job that creates a branch or a pull request", holds: (w) => !createsABranchOrPullRequest(w) },
  { name: "does not use A11IGN_BOT_TOKEN", holds: (w) => !JSON.stringify(w).includes("A11IGN_BOT_TOKEN") },
  { name: "the calling job holds id-token: write", holds: (w) => callers(w).some((job) => job.permissions?.["id-token"] === "write") },
  { name: "the calling job publishes to the registry (kind: npm)", holds: (w) => callers(w).some((job) => job.with?.kind === "npm") },
  {
    name: "the calling job never cancels a release in flight",
    holds: (w) => callers(w).some((job) => job.concurrency?.["cancel-in-progress"] === false),
  },
  { name: "has no workflow_dispatch", holds: (w) => !("workflow_dispatch" in (w.on ?? {})) },
  {
    name: "has an npm-ready gate job that holds no permission and reads vars.NPM_TRUSTED_PUBLISHING",
    holds: (w) => {
      const gate = w.jobs?.["npm-ready"];
      return JSON.stringify(gate?.permissions) === "{}" && JSON.stringify(gate?.steps ?? []).includes("vars.NPM_TRUSTED_PUBLISHING");
    },
  },
  {
    name: "the gate says why nothing is published, in a notice and in the step summary, and exits 0",
    holds: (w) => gateRun(w).includes(`::notice title=${NOTICE_TITLE}::`) && gateRun(w).includes("$GITHUB_STEP_SUMMARY") && !/exit [1-9]/.test(gateRun(w)),
  },
  {
    name: "the gate may be cancelled by a newer push, and the publishing job never is",
    holds: (w) => w.jobs?.["npm-ready"]?.concurrency?.["cancel-in-progress"] === true && callers(w).every((job) => job.concurrency?.["cancel-in-progress"] === false),
  },
  {
    name: "the calling job needs the gate and is skipped, not failed, until it is ready",
    holds: (w) => callers(w).some((job) => [job.needs].flat().includes("npm-ready") && job.if === "needs.npm-ready.outputs.ready == 'true'"),
  },
  { name: "holds no token and no secret", holds: (w) => !/NPM_TOKEN|NODE_AUTH_TOKEN|secrets\./.test(JSON.stringify(w)) },
  {
    name: "triggers on a push to main and nothing else",
    holds: (w) => JSON.stringify(Object.keys(w.on ?? {})) === '["push"]' && JSON.stringify(w.on?.push?.branches) === '["main"]',
  },
];

export function refusals(text: string): string[] {
  const workflow = parse(text) as Workflow;
  return PROPERTIES.filter((property) => !property.holds(workflow, text)).map((property) => property.name);
}

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const release = read("../.github/workflows/release.yml");
// The workflow this row replaced, kept as it was at the branch point: the positive control, which must be REFUSED.
const before = read("./fixtures/release-before-3713.yml");

test("release.yml breaks none of the properties", () => {
  assert.deepEqual(refusals(release), []);
});

test("CONTROL: the version-pull-request workflow it replaced is refused for each property it breaks", () => {
  assert.deepEqual(refusals(before), [
    "calls the reusable per-merge workflow, pinned by full sha",
    "has no changesets/action step",
    "has no job that creates a branch or a pull request",
    "does not use A11IGN_BOT_TOKEN",
    "the calling job holds id-token: write",
    "the calling job publishes to the registry (kind: npm)",
    "the calling job never cancels a release in flight",
    "has an npm-ready gate job that holds no permission and reads vars.NPM_TRUSTED_PUBLISHING",
    "the gate says why nothing is published, in a notice and in the step summary, and exits 0",
    "the gate may be cancelled by a newer push, and the publishing job never is",
    "the calling job needs the gate and is skipped, not failed, until it is ready",
    "holds no token and no secret",
  ]);
});

// A passing file is read against failing ones: each mutation breaks ONE property of a file that holds them all, and only that one is named.
function mutated(edit: (workflow: Workflow) => void): string[] {
  const workflow = parse(release) as Workflow;
  assert.equal(callers(workflow).length, 1, "positive control: the file this mutates has its calling job");
  edit(workflow);
  return refusals(JSON.stringify(workflow));
}

const MUTATIONS: { breaks: string; edit: (workflow: Workflow) => void }[] = [
  {
    breaks: "calls the reusable per-merge workflow, pinned by full sha",
    edit: (w) => void (callers(w)[0].uses = "hey-proxie/toolchain/.github/workflows/release-per-merge.yml@main"),
  },
  {
    breaks: "has no changesets/action step",
    edit: (w) => void (w.jobs!.version = { steps: [{ uses: "changesets/action@ae32849d5ba541f9ae29e40e22a623bc13562f51" }] }),
  },
  {
    breaks: "has no job that creates a branch or a pull request",
    edit: (w) => void (w.jobs!.version = { permissions: { "pull-requests": "write" } }),
  },
  {
    breaks: "has no job that creates a branch or a pull request",
    edit: (w) => void (w.jobs!.version = { steps: [{ run: "git push origin HEAD:refs/heads/release" }] }),
  },
  {
    breaks: "does not use A11IGN_BOT_TOKEN",
    edit: (w) => void (callers(w)[0].with = { ...callers(w)[0].with, token: "${{ secrets.A11IGN_BOT_TOKEN }}" }),
  },
  { breaks: "the calling job holds id-token: write", edit: (w) => void delete callers(w)[0].permissions!["id-token"] },
  { breaks: "the calling job publishes to the registry (kind: npm)", edit: (w) => void (callers(w)[0].with!.kind = "tag") },
  { breaks: "the calling job never cancels a release in flight", edit: (w) => void (callers(w)[0].concurrency!["cancel-in-progress"] = true) },
  { breaks: "has an npm-ready gate job that holds no permission and reads vars.NPM_TRUSTED_PUBLISHING", edit: (w) => void (w.jobs!["npm-ready"].permissions = { contents: "read" }) },
  { breaks: "the gate says why nothing is published, in a notice and in the step summary, and exits 0", edit: (w) => void (w.jobs!["npm-ready"].steps![0].run = "exit 1") },
  { breaks: "the calling job needs the gate and is skipped, not failed, until it is ready", edit: (w) => void delete callers(w)[0].if },
  { breaks: "holds no token and no secret", edit: (w) => void (callers(w)[0].with = { ...callers(w)[0].with, token: "${{ secrets.NPM_TOKEN }}" }) },
  { breaks: "the gate may be cancelled by a newer push, and the publishing job never is", edit: (w) => void (w.jobs!["npm-ready"].concurrency!["cancel-in-progress"] = false) },
  { breaks: "has no workflow_dispatch", edit: (w) => void (w.on!.workflow_dispatch = {}) },
  { breaks: "triggers on a push to main and nothing else", edit: (w) => void (w.on!.push!.branches = ["main", "agent/x"]) },
];

for (const { breaks, edit } of MUTATIONS) {
  test(`MUTATION: ${breaks}`, () => {
    assert.ok(breaks, "positive control: a mutation names what it breaks");
    assert.ok(refusals(release).length === 0, "positive control: the file it mutates passes");
    assert.ok(mutated(edit).includes(breaks), "the mutation is refused for the property it broke");
  });
}

test("a mutation that breaks nothing is not counted as a refusal (the marker does not complain of an absent fault)", () => {
  assert.deepEqual(mutated(() => undefined), []);
});

test("the tags a release pushes are not a branch: `git push --tags` is allowed", () => {
  assert.equal(BRANCH_WRITING_RUN.test("git push origin --tags"), false);
  assert.equal(BRANCH_WRITING_RUN.test("git push origin HEAD:main"), true);
});

// WHERE THE `environment` LIVES: GitHub refuses `environment:` on a job that calls a reusable workflow, so the environment `npm-publish`
// (limited to `main`, and the one the npm trusted-publisher entry names) is on the publishing job of the CALLED file, and the caller's job
// holds `id-token: write` because a called workflow can keep or reduce a permission and never gain one.
const called = parse(read("../.github/workflows/release-per-merge.yml")) as Workflow;

test("the publishing job of the called workflow holds id-token: write and runs in npm-publish", () => {
  const publish = called.jobs?.publish;
  assert.ok(publish, "positive control: the called workflow has a publish job");
  assert.equal(publish.environment, "npm-publish");
  assert.equal(publish.permissions?.["id-token"], "write");
});

// THE DIST-TAG A CALLER NAMES (a11ign/a11ign#3945): changesets passes `--tag latest` itself when none is given, so without the flag a push
// can only publish to `latest`. The input defaults to `latest`, so a caller that names no tag publishes exactly as before.
type CalledWorkflow = {
  on?: { workflow_call?: { inputs?: Record<string, { default?: string; type?: string; required?: boolean; description?: string }> } };
  jobs?: Record<string, { steps?: (Step & { name?: string; env?: Record<string, string> })[] }>;
};
const calledWorkflow = called as CalledWorkflow;
const step = (job: string, name: RegExp) => calledWorkflow.jobs?.[job]?.steps?.find((s) => name.test(s.name ?? ""));

test("dist-tag is an optional string input that defaults to latest, so a caller that names none publishes as before", () => {
  const input = calledWorkflow.on?.workflow_call?.inputs?.["dist-tag"];
  assert.ok(input, "the called workflow takes a dist-tag input");
  assert.equal(input.type, "string");
  assert.equal(input.required, false);
  assert.equal(input.default, "latest");
  assert.match(input.description ?? "", /only names the tag the registry gets/);
});

test("the Publish step carries --tag with the dist-tag input", () => {
  const publish = step("publish", /^Publish$/);
  assert.ok(publish, "positive control: the publish job has its Publish step");
  assert.match(publish.run ?? "", /^pnpm exec changeset publish --tag \$\{\{ inputs\.dist-tag \}\}$/);
});

// The Release script is run as written, with a stub `gh`, so what is read is the flag `gh release create` is given and not the words around it.
function releaseFlag(distTag: string, dir: string, lone?: boolean): string {
  const run = step("tag", /^A GitHub Release per tag/)?.run;
  assert.ok(run, "positive control: the tag job has its Release step");
  const sandbox = mkdtempSync(join(tmpdir(), "release-flag-"));
  try {
    mkdirSync(join(sandbox, "bin"));
    mkdirSync(join(sandbox, "carry"));
    writeFileSync(join(sandbox, "bin", "gh"), '#!/bin/sh\necho "$@"\n', { mode: 0o755 });
    writeFileSync(join(sandbox, "bin", "node"), "#!/bin/sh\n", { mode: 0o755 });
    writeFileSync(join(sandbox, "carry", "release.json"), JSON.stringify({ packages: [{ tag: "t@1.0.0", dir, version: "1.0.0", ...(lone === undefined ? {} : { lone }) }] }));
    const output = execFileSync("bash", ["-eo", "pipefail", "-c", run], {
      cwd: sandbox,
      encoding: "utf8",
      env: { PATH: `${join(sandbox, "bin")}:${process.env.PATH}`, RUNNER_TEMP: sandbox, GITHUB_STEP_SUMMARY: "/dev/null", GITHUB_SHA: "x", DIST_TAG: distTag },
    });
    return output.split("\n").find((line) => line.startsWith("release create")) ?? "";
  } finally {
    rmSync(sandbox, { recursive: true });
  }
}

test("the Release of the root package is --latest on latest, and is not on any other dist-tag", () => {
  assert.match(releaseFlag("latest", "."), / --latest$/);
  assert.match(releaseFlag("next", "."), / --latest=false$/);
});

test("a package that is not the root is never marked latest, whatever the dist-tag", () => {
  assert.match(releaseFlag("latest", "packages/a"), / --latest=false$/);
  assert.match(releaseFlag("next", "packages/a"), / --latest=false$/);
});

// THE LONE PACKAGE BELOW THE ROOT (a11ign/a11ign#3966): the input is optional and empty by default, so a caller that sets nothing is unchanged, and
// it reaches the version script by the one environment variable the script reads.
test("lone-package-dir is an optional string input that defaults to empty, so a caller that names none is unchanged", () => {
  const input = calledWorkflow.on?.workflow_call?.inputs?.["lone-package-dir"];
  assert.ok(input, "the called workflow takes a lone-package-dir input");
  assert.equal(input.type, "string");
  assert.equal(input.required, false);
  assert.equal(input.default, "");
});

test("the version step hands the input to the script as LONE_PACKAGE_DIR", () => {
  const release = step("version", /^The release commit/);
  assert.ok(release, "positive control: the version job has its release-commit step");
  assert.equal(release.env?.LONE_PACKAGE_DIR, "${{ inputs.lone-package-dir }}");
});

test("the Release of a lone package below the root is --latest on latest only, and a package that is not lone never is", () => {
  assert.match(releaseFlag("latest", "packages/lab", true), / --latest$/);
  assert.match(releaseFlag("next", "packages/lab", true), / --latest=false$/);
  assert.match(releaseFlag("latest", "packages/a", false), / --latest=false$/);
});

// A CALLER'S FILES IN THE RELEASE (a11ign/announcement-emulator, A11-232): `release-files` names an artifact from earlier in the run and `after-version` a command for the
// `version` job. Both are optional and empty by default, so a caller that sets neither is unchanged: nothing is downloaded, no command is run, no asset is attached.
for (const name of ["release-files", "after-version"]) {
  test(`${name} is an optional string input that defaults to empty, so a caller that names none is unchanged`, () => {
    const input = calledWorkflow.on?.workflow_call?.inputs?.[name];
    assert.ok(input, `the called workflow takes a ${name} input`);
    assert.equal(input.type, "string");
    assert.equal(input.required, false);
    assert.equal(input.default, "");
  });
}

const downloads = (job: string) => (called.jobs?.[job]?.steps ?? []).filter((s) => (s.uses ?? "").startsWith("actions/download-artifact") && s.with?.name === "${{ inputs.release-files }}");

test("the version and tag jobs download the release-files artifact, and only when one is named", () => {
  for (const job of ["version", "tag"]) {
    const found = downloads(job);
    assert.equal(found.length, 1, `${job} downloads the named artifact once`);
    assert.equal(found[0].if, job === "tag" ? "inputs.release-files != ''" : "steps.plan.outputs.count != '0' && inputs.release-files != ''", `${job}: no input, no download`);
    assert.equal(found[0].with?.path, "${{ runner.temp }}/release-files");
  }
  const check = step("version", /^The release-files artifact has files/);
  assert.ok(check, "positive control: the version job checks the artifact has files, before any commit");
  assert.equal(check.if, "steps.plan.outputs.count != '0' && inputs.release-files != ''");
  assert.match(check.run ?? "", /release-per-merge\.ts assets "\$RUNNER_TEMP\/release-files"/);
  const names = (calledWorkflow.jobs?.version?.steps ?? []).map((s) => s.name ?? s.uses ?? "");
  assert.ok(names.indexOf(check.name ?? "") > names.findIndex((n) => n.startsWith("actions/download-artifact")) && names.indexOf(check.name ?? "") < names.findIndex((n) => /^The release commit/.test(n)), "after the download and before the release commit");
  assert.deepEqual(["gate", "publish"].map((job) => downloads(job).length), [0, 0], "the publishing job, which holds the OIDC token, downloads nothing of the caller's");
});

test("after-version reaches the version step as AFTER_VERSION beside RELEASE_FILES, and no other job reads the input", () => {
  const release = step("version", /^The release commit/);
  assert.ok(release, "positive control: the version job has its release-commit step");
  assert.equal(release.env?.AFTER_VERSION, "${{ inputs.after-version }}");
  assert.equal(release.env?.RELEASE_FILES_ARTIFACT, "${{ inputs.release-files }}");
  assert.match(release.run ?? "", /\[ -n "\$RELEASE_FILES_ARTIFACT" \]; then export RELEASE_FILES="\$RUNNER_TEMP\/release-files"/, "the directory is exported only where an artifact was named");
  const readers = Object.entries(called.jobs ?? {}).filter(([, job]) => JSON.stringify(job).includes("inputs.after-version")).map(([name]) => name);
  assert.deepEqual(readers, ["version"], "the caller's command runs where no credential and no write permission are held");
  assert.deepEqual((called.jobs?.version as Job).permissions, { contents: "read" });
});

// The Release step is run as written, with the real script and a stub `gh`, so what is read is the argument list `gh release create` is given.
function releaseCreate({ dir, lone, releaseFiles }: { dir: string; lone?: boolean; releaseFiles?: "none" | "empty" | "three" }): string {
  const run = step("tag", /^A GitHub Release per tag/)?.run;
  assert.ok(run, "positive control: the tag job has its Release step");
  const sandbox = mkdtempSync(join(tmpdir(), "release-assets-"));
  try {
    mkdirSync(join(sandbox, "bin"));
    mkdirSync(join(sandbox, "carry"));
    mkdirSync(join(sandbox, ".release-tool", "scripts"), { recursive: true });
    copyFileSync(new URL("./release-per-merge.ts", import.meta.url), join(sandbox, ".release-tool", "scripts", "release-per-merge.ts"));
    declareModule(join(sandbox, ".release-tool"));
    mkdirSync(join(sandbox, dir), { recursive: true });
    writeFileSync(join(sandbox, dir, "CHANGELOG.md"), "# p\n\n## 1.0.0\n\nthe notes\n");
    writeFileSync(join(sandbox, "bin", "gh"), '#!/bin/sh\necho "$@"\n', { mode: 0o755 });
    writeFileSync(join(sandbox, "carry", "release.json"), JSON.stringify({ packages: [{ tag: "t@1.0.0", dir, version: "1.0.0", ...(lone === undefined ? {} : { lone }) }] }));
    const files = join(sandbox, "release-files");
    if (releaseFiles === "empty") mkdirSync(join(files, "assets"), { recursive: true });
    if (releaseFiles === "three") {
      mkdirSync(join(files, "assets"), { recursive: true });
      for (const file of ["SHA256SUMS", "b.tar.xz", "a.tar.xz"]) writeFileSync(join(files, "assets", file), file);
      mkdirSync(join(files, "pins"));
      writeFileSync(join(files, "pins", "pin-a.json"), "{}");
    }
    const output = execFileSync("bash", ["-eo", "pipefail", "-c", run], {
      cwd: sandbox,
      encoding: "utf8",
      env: { PATH: `${join(sandbox, "bin")}:${process.env.PATH}`, RUNNER_TEMP: sandbox, GITHUB_STEP_SUMMARY: "/dev/null", GITHUB_SHA: "x", DIST_TAG: "preview", ...TYPE_STRIPPING_ENV, RELEASE_FILES_ARTIFACT: releaseFiles ? "release-files" : "" },
    });
    return (output.split("\n").find((line) => line.startsWith("release create")) ?? "").replaceAll(sandbox, "<sandbox>");
  } finally {
    rmSync(sandbox, { recursive: true });
  }
}

test("the lone package's Release is created with every file of assets/ in the one call, and no pins or reports", () => {
  const line = releaseCreate({ dir: "middleware", lone: true, releaseFiles: "three" });
  assert.match(line, /^release create t@1\.0\.0 --verify-tag --title t@1\.0\.0 --notes-file <sandbox>\/notes\.md --latest=false <sandbox>\/release-files\/assets\/SHA256SUMS <sandbox>\/release-files\/assets\/a\.tar\.xz <sandbox>\/release-files\/assets\/b\.tar\.xz$/);
  assert.match(releaseCreate({ dir: ".", lone: true, releaseFiles: "three" }), /release-files\/assets\/SHA256SUMS .*b\.tar\.xz$/, "a lone package at the root gets them too");
});

test("a package that is not the lone one gets no asset, and a caller that names no release-files attaches nothing", () => {
  assert.doesNotMatch(releaseCreate({ dir: "packages/a", lone: false, releaseFiles: "three" }), /release-files/);
  assert.doesNotMatch(releaseCreate({ dir: ".", lone: false, releaseFiles: "three" }), /release-files/, "the root is an ordinary package when the caller names another directory as the lone one");
  assert.doesNotMatch(releaseCreate({ dir: "middleware", lone: true }), /release-files/);
  assert.match(releaseCreate({ dir: "middleware", lone: true }), /--notes-file <sandbox>\/notes\.md --latest=false$/, "the call is the one it was");
});

test("a release-files artifact with nothing in assets/ fails the step before any Release is created", () => {
  assert.throws(() => releaseCreate({ dir: "middleware", lone: true, releaseFiles: "empty" }), /holds no file/);
});

// THE GATE'S SHELL IS RUN, not read: the `run:` of `npm-ready`'s step is executed by bash with the variable ready, unset and not `ready`, and the step's
// outputs, notice, summary and exit status are asserted. Reversing the condition or emitting `ready=true` in the not-ready branch turns these red.
const GATE_STEP = (parse(release) as Workflow).jobs!["npm-ready"].steps![0].run!;

function runGate(script: string, variable: string | undefined) {
  const dir = mkdtempSync(join(tmpdir(), "npm-ready-"));
  try {
    const output = join(dir, "output");
    const summary = join(dir, "summary");
    writeFileSync(output, "");
    writeFileSync(summary, "");
    const env: Record<string, string> = { PATH: process.env.PATH ?? "", GITHUB_OUTPUT: output, GITHUB_STEP_SUMMARY: summary };
    if (variable !== undefined) env.NPM_TRUSTED_PUBLISHING = variable;
    let stdout = "";
    let status = 0;
    try {
      stdout = execFileSync("bash", ["-e", "-c", script], { env, encoding: "utf8" });
    } catch (error) {
      status = (error as { status: number }).status;
    }
    return { status, stdout, output: readFileSync(output, "utf8"), summary: readFileSync(summary, "utf8") };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("the gate run with NPM_TRUSTED_PUBLISHING=ready outputs ready=true, exits 0 and prints no notice", () => {
  const run = runGate(GATE_STEP, "ready");
  assert.deepEqual({ status: run.status, output: run.output, summary: run.summary }, { status: 0, output: "ready=true\n", summary: "" });
  assert.doesNotMatch(run.stdout, /::notice/);
});

for (const [label, value] of [["unset", undefined], ["empty", ""], ["not `ready`", "yes"], ["`Ready` in another case", "Ready"]] as const) {
  test(`the gate run with NPM_TRUSTED_PUBLISHING ${label} outputs ready=false, exits 0, and says in a notice and the summary why nothing is published`, () => {
    const run = runGate(GATE_STEP, value);
    assert.equal(run.status, 0, "a not-ready gate must not fail main");
    assert.equal(run.output, "ready=false\n");
    assert.match(run.stdout, new RegExp(`^::notice title=${NOTICE_TITLE}::@hey-proxie/toolchain is not released: the npm org .hey-proxie. and its trusted publisher`, "m"));
    assert.match(run.summary, /NPM_TRUSTED_PUBLISHING=ready\. Nothing is published by hand or with a token\./);
  });
}

test("CONTROL: a gate whose condition is reversed, or that says ready=true when not ready, is seen to fail the same assertions", () => {
  const reversed = GATE_STEP.replace('= "ready"', '!= "ready"');
  assert.notEqual(reversed, GATE_STEP, "positive control: the mutation changed the script");
  assert.equal(runGate(reversed, "ready").output, "ready=false\n", "the reversed gate withholds a ready release");
  assert.equal(runGate(reversed, undefined).output, "ready=true\n", "the reversed gate opens when not ready");
  const alwaysOpen = GATE_STEP.replace('echo "ready=false"', 'echo "ready=true"');
  assert.notEqual(alwaysOpen, GATE_STEP);
  assert.equal(runGate(alwaysOpen, undefined).output, "ready=true\n");
});
