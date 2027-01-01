/**
 * THE WORKFLOW CHECK, over trees written here: each rule on a tree that keeps it, and on copies with exactly one thing broken.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkWorkflowTree, describeProblem, main, type Reads } from "./workflow-check.ts";
import { fetchCalled, rawUrlOf } from "./workflow-check/read-called.ts";
import { enderIf, GATE_IF } from "./workflow-check/end-run-rule.ts";

const SHA = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const END_RUN = `hey-proxie/toolchain/actions/end-run@${SHA}`;
const VERDICT = `hey-proxie/toolchain/actions/run-verdict@${SHA}`;
const CI = ".github/workflows/ci.yml";
const noCalls = async (uses: string): Promise<string> => assert.fail(`nothing was to be read, and ${uses} was`);

const GOOD = `name: ci
on:
  pull_request:
  merge_group:
concurrency:
  group: ci-\${{ github.event.pull_request.number || github.ref }}
  cancel-in-progress: \${{ github.event_name == 'pull_request' }}
jobs:
  changeset:
    uses: ./.github/workflows/called.yml
  end-changeset:
    needs: changeset
    if: \${{ ${enderIf("changeset")} }}
    runs-on: ubuntu-latest
    timeout-minutes: 5
    permissions: { actions: write }
    steps:
      - uses: ${END_RUN}
        with: { failed-job: changeset }
  report:
    runs-on: ubuntu-latest
    timeout-minutes: 5
    continue-on-error: true
    steps:
      - run: echo report
  checks:
    runs-on: ubuntu-latest
    timeout-minutes: 15
    permissions: { contents: read }
    steps:
      - uses: actions/checkout@v7
      - run: pnpm test
  end-checks:
    needs: checks
    if: \${{ ${enderIf("checks")} }}
    runs-on: ubuntu-latest
    timeout-minutes: 5
    permissions: { actions: write }
    steps:
      - uses: ${END_RUN}
        with: { failed-job: checks }
  gate:
    needs: [changeset, checks, end-changeset, end-checks]
    if: \${{ ${GATE_IF} }}
    runs-on: ubuntu-latest
    timeout-minutes: 5
    permissions: { actions: write }
    steps:
      - uses: ${VERDICT}
      - run: "true"
`;
const CALLED = "on: workflow_call\njobs:\n  inner:\n    runs-on: ubuntu-latest\n    timeout-minutes: 5\n    steps: [{ run: 'true' }]\n";

/** The problem lines of the good tree with `from` replaced by `to` in `ci.yml`. */
async function broken(from: string, to: string): Promise<string[]> {
  assert.ok(GOOD.includes(from), `the good tree holds no ${from}`);
  const { problems } = await checkWorkflowTree({ [CI]: GOOD.replace(from, () => to), ".github/workflows/called.yml": CALLED }, noCalls);
  return problems.map(describeProblem);
}

const only = (lines: string[], pattern: RegExp): void => {
  assert.equal(lines.length, 1, lines.join("\n"));
  assert.match(lines[0], pattern);
};

test("a tree that keeps every rule has no problem", async () => {
  const result = await checkWorkflowTree({ [CI]: GOOD, ".github/workflows/called.yml": CALLED }, noCalls);
  assert.deepEqual(result.problems, []);
  assert.equal(result.ok, true);
  assert.equal(result.workflowCount, 2);
});

test("a tree with no workflow is not ok", async () => {
  const result = await checkWorkflowTree({ "README.md": "x" }, noCalls);
  assert.equal(result.ok, false);
  assert.match(result.message, /holds no workflow/);
});

test("limit: a job with none, or with one that is not a whole number from 1 up, is named", async () => {
  const report = "    timeout-minutes: 5\n    continue-on-error";
  only(await broken(report, "    continue-on-error"), /^\[limit\] \.github\/workflows\/ci\.yml: report: no timeout-minutes/);
  for (const value of ["0", "1.5", '"5"', "${{ inputs.limit }}"]) {
    only(await broken(report, `    timeout-minutes: ${value}\n    continue-on-error`), /report: timeout-minutes is .* not a whole number/);
  }
});

test("limit: above 60 needs a reason on the same line, and 60 does not", async () => {
  const report = "timeout-minutes: 5\n    continue-on-error";
  only(await broken(report, "timeout-minutes: 61\n    continue-on-error"), /report: timeout-minutes is 61, above 60, with no reason/);
  only(await broken(report, "timeout-minutes: 61 #\n    continue-on-error"), /no reason/);
  only(await broken(report, "# the corpus takes 70\n    timeout-minutes: 90\n    continue-on-error"), /no reason/);
  assert.deepEqual(await broken(report, "timeout-minutes: 90 # the corpus takes 70\n    continue-on-error"), []);
  assert.deepEqual(await broken(report, "timeout-minutes: 60\n    continue-on-error"), []);
});

test("called-limit: a called workflow's job with no limit is named, from the tree and from another repository", async () => {
  const unlimited = CALLED.replace("    timeout-minutes: 5\n", "");
  const local = await checkWorkflowTree({ [CI]: GOOD, ".github/workflows/called.yml": unlimited }, noCalls);
  assert.match(local.message, /\[called-limit\] \.github\/workflows\/ci\.yml: changeset: calls \.\/\.github\/workflows\/called\.yml: in its job inner: no timeout-minutes/);

  const asked: string[] = [];
  const uses = `someone/else/.github/workflows/x.yml@${SHA}`;
  const tree = { [CI]: GOOD.replace("./.github/workflows/called.yml", uses) };
  const remote = await checkWorkflowTree(tree, async (called) => {
    asked.push(called);
    return unlimited;
  });
  assert.deepEqual(asked, [uses]);
  only(remote.problems.map(describeProblem), /^\[called-limit\].*in its job inner/);
});

test("called-limit: a workflow called by a called workflow is read too, and an endless chain is refused", async () => {
  const caller = "on: workflow_call\njobs:\n  next:\n    uses: ./.github/workflows/deep.yml\n";
  const deep = CALLED.replace("    timeout-minutes: 5\n", "");
  const nested = await checkWorkflowTree({ [CI]: GOOD, ".github/workflows/called.yml": caller, ".github/workflows/deep.yml": deep }, noCalls);
  assert.match(nested.message, /changeset: calls .*: in its job inner: no timeout-minutes/);
  const loop = caller.replace("deep.yml", "called.yml");
  await assert.rejects(checkWorkflowTree({ [CI]: GOOD, ".github/workflows/called.yml": loop }, noCalls), /more than 10 workflows deep/);
});

test("called-limit: ten workflows deep are read, and an eleventh is refused", async () => {
  const chain = (length: number): Record<string, string> => Object.fromEntries(Array.from({ length }, (_, at) => [
    `.github/workflows/${at === 0 ? "called" : `deep${at}`}.yml`,
    at === length - 1 ? CALLED : `on: workflow_call\njobs:\n  next:\n    uses: ./.github/workflows/deep${at + 1}.yml\n`,
  ]));
  assert.deepEqual((await checkWorkflowTree({ [CI]: GOOD, ...chain(10) }, noCalls)).problems, []);
  await assert.rejects(checkWorkflowTree({ [CI]: GOOD, ...chain(11) }, noCalls), /more than 10 workflows deep/);
});

const GROUP = "  group: ci-${{ github.event.pull_request.number || github.ref }}\n";
const CANCEL = "  cancel-in-progress: ${{ github.event_name == 'pull_request' }}\n";

test("newer-push: no concurrency is named for each job, and one on every job is enough", async () => {
  const none = await broken(`concurrency:\n${GROUP}${CANCEL}`, "");
  assert.equal(none.length, 6, none.join("\n"));
  for (const line of none) assert.match(line, /^\[newer-push\].*has no concurrency group/);
  const perJob = GOOD.replace(`concurrency:\n${GROUP}${CANCEL}`, "")
    .replace(/^ {2}(changeset|end-changeset|report|checks|end-checks|gate):\n/gm, (head) => `${head}    concurrency: { group: "x-\${{ github.head_ref }}", cancel-in-progress: true }\n`);
  assert.deepEqual((await checkWorkflowTree({ [CI]: perJob, ".github/workflows/called.yml": CALLED }, noCalls)).problems, []);
});

test("newer-push: a group that does not name the pull request, or a cancel that is not true for pull_request, is named", async () => {
  only(await broken(GROUP, "  group: ci-${{ github.sha }}\n"), /does not name the pull request/);
  only(await broken(CANCEL, ""), /cancel-in-progress is not true/);
  for (const value of ["false", "${{ github.event_name == 'push' }}", "${{ github.event_name == 'pull_request' && false }}", "${{ github.event_name != 'pull_request' }}"]) {
    only(await broken(CANCEL, `  cancel-in-progress: ${value}\n`), /cancel-in-progress is not true/);
  }
  for (const value of ["true", "${{ github.ref != 'refs/heads/main' }}", "${{ github.event_name != 'merge_group' }}", "${{ github.event_name == 'push' || github.event_name == 'pull_request' }}"]) {
    assert.deepEqual(await broken(CANCEL, `  cancel-in-progress: ${value}\n`), [], value);
  }
});

test("newer-push: a workflow that says why it keeps older runs is accepted, and one whose types leave out synchronize is not asked", async () => {
  assert.deepEqual(await broken(`concurrency:\n${GROUP}${CANCEL}`, "# workflow-check: keeps older runs: each run reports on its own commit\nconcurrency:\n  group: x\n"), []);
  only(await broken(GROUP, "  group: x\n").then((lines) => lines), /does not name/);
  assert.deepEqual(await broken(`  pull_request:\n  merge_group:\nconcurrency:\n${GROUP}`, "  pull_request:\n    types: [opened]\n  merge_group:\nconcurrency:\n  group: x\n"), []);
});

test("newer-push: only the comment straight above the key says that older runs are kept", async () => {
  const apart = "# workflow-check: keeps older runs: once meant\nenv: {}\nconcurrency:\n  group: x\n";
  only(await broken(`concurrency:\n${GROUP}${CANCEL}`, apart), /does not name the pull request/);
});

const ENDER = `  end-checks:\n    needs: checks\n    if: \${{ ${enderIf("checks")} }}\n`;
const WITH = "with: { failed-job: checks }";

test("end-run: a job with no end-<job> beside it is named, a called workflow's job too", async () => {
  for (const id of ["checks", "changeset"]) {
    const lines = await broken(`  end-${id}:\n`, `  other-${id}:\n`);
    assert.match(lines.join("\n"), new RegExp(`${id}: no job end-${id} ends the run for it`));
  }
});

test("end-run: the end job waits for its job alone, runs when that one failed or was cut, and names it", async () => {
  only(await broken(ENDER, ENDER.replace(/if: .*/, "if: failure()")), /end-checks: its if is not exactly/);
  only(await broken(ENDER, ENDER.replace("needs: checks", "needs: [checks, changeset]")), /end-checks: its needs is not checks alone/);
  only(await broken(WITH, "with: { failed-job: other }"), /end-checks: its failed-job is not checks/);
});

test("end-run: the end job is the one pinned step, with no name or if, and holds actions: write alone", async () => {
  const step = `uses: ${END_RUN}\n        ${WITH}`;
  only(await broken(step, `uses: hey-proxie/toolchain/actions/end-run@main\n        ${WITH}`), /end-checks: its step is not .*@<full sha>/);
  only(await broken(step, `${step}\n        if: always()`), /end-checks: its end-run step has an if/);
  only(await broken(step, `${step}\n        name: stop`), /end-checks: its end-run step has a name/);
  only(await broken(step, `${step}\n      - run: echo after`), /end-checks: it has a step besides end-run/);
  only(await broken(step, `${step}\n        continue-on-error: true`), /end-checks: continue-on-error/);
  const grant = "permissions: { actions: write }\n    steps:\n      - uses: " + END_RUN + "\n        " + WITH;
  only(await broken(grant, grant.replace("actions: write", "actions: write, contents: read")), /end-checks: its permissions are not `actions: write` alone/);
  const none = await broken(grant, grant.replace("{ actions: write }", "{}"));
  assert.match(none.join("\n"), /end-checks: its permissions lack actions: write/);
});

test("end-run: no other job holds the token or carries the step, and a job that may fail has no end job", async () => {
  only(await broken("permissions: { contents: read }", "permissions: { actions: write }").then((lines) => lines.filter((line) => line.startsWith("[end-run]"))), /checks: it holds actions: write, which only/);
  only(await broken("      - run: pnpm test\n", `      - run: pnpm test\n      - uses: ${END_RUN}\n`), /checks: it carries the end-run step/);
  only(await broken("    timeout-minutes: 15\n", "    timeout-minutes: 15\n    continue-on-error: true\n"), /checks: it has continue-on-error, so .* end-checks must not/);
});

test("end-run: gate has the exact if, run-verdict first, the permission, every end job in needs, and no end-run step", async () => {
  only(await broken(GATE_IF, "always()"), /gate: its if is not exactly/);
  only(await broken(`      - uses: ${VERDICT}\n      - run: "true"\n`, `      - run: "true"\n      - uses: ${VERDICT}\n`), /first step is not .*run-verdict/);
  only(await broken("permissions: { actions: write }\n    steps:\n      - uses: " + VERDICT, "permissions: {}\n    steps:\n      - uses: " + VERDICT), /gate: its permissions lack actions: write/);
  only(await broken(`      - run: "true"\n`, `      - run: "true"\n      - uses: ${END_RUN}\n`), /gate: it carries the end-run step/);
  only(await broken("checks, end-changeset, end-checks]", "checks, end-changeset]"), /gate: its needs lacks end-checks/);
});

test("end-run: neither gate nor its verdict step may be skipped or allowed to fail", async () => {
  const needs = "    needs: [changeset, checks, end-changeset, end-checks]\n";
  only(await broken(needs, `${needs}    continue-on-error: true\n`), /gate: continue-on-error/);
  only(await broken(`      - uses: ${VERDICT}\n`, `      - uses: ${VERDICT}\n        continue-on-error: true\n`), /gate: continue-on-error/);
  only(await broken(`      - uses: ${VERDICT}\n`, `      - uses: ${VERDICT}\n        if: false\n`), /gate: its first step has an if/);
});

test("write-token: a job with actions: write and a checkout, an install or a run of repository code is refused", async () => {
  const other = (steps: string, grant = "{ actions: write }") => `on: push\njobs:\n  a:\n    runs-on: x\n    timeout-minutes: 5\n    permissions: ${grant}\n    steps:\n${steps}`;
  const problems = async (text: string) => (await checkWorkflowTree({ [CI]: text }, noCalls)).problems.map(describeProblem);
  for (const steps of [
    "      - uses: actions/checkout@v7\n", "      - uses: ./.github/actions/x\n", "      - run: pnpm install\n", "      - run: npm ci\n", "      - run: npx some-tool\n",
    "      - run: pip install x\n", "      - run: git clone https://example.test/r\n", "      - run: ./scripts/x.sh\n", "      - run: node scripts/x.ts\n", "      - run: pnpm build\n", "      - run: pnpm --frozen-lockfile install\n", "      - run: make dist\n",
  ]) {
    only(await problems(other(steps)), /^\[write-token\].*a: it holds actions: write and has/);
    assert.deepEqual(await problems(other(steps, "{ actions: read }")), [], steps);
  }
  only(await problems(other("      - run: pnpm test\n", "write-all")), /write-token/);
  assert.deepEqual(await problems(other("      - run: gh workflow run ci.yml\n")), []);
});

test("write-token: a grant for the whole workflow counts, and so does one handed to a called workflow", async () => {
  const workflowWide = "on: push\npermissions: { actions: write }\njobs:\n  a:\n    runs-on: x\n    timeout-minutes: 5\n    steps: [{ uses: actions/checkout@v7 }]\n";
  only((await checkWorkflowTree({ [CI]: workflowWide }, noCalls)).problems.map(describeProblem), /write-token.*a: .*a checkout/);
  const caller = "on: push\njobs:\n  call:\n    permissions: { actions: write }\n    uses: ./.github/workflows/called.yml\n";
  const called = CALLED.replace("run: 'true'", "run: 'npm ci'");
  const tree = { [CI]: caller, ".github/workflows/called.yml": called };
  only((await checkWorkflowTree(tree, noCalls)).problems.map(describeProblem), /write-token.*call: .*in its job inner/);
  const narrowed = called.replace("    runs-on", "    permissions: { contents: read }\n    runs-on");
  assert.deepEqual((await checkWorkflowTree({ ...tree, ".github/workflows/called.yml": narrowed }, noCalls)).problems, []);
});

test("called-limit: a ./ call inside another repository's workflow is read there, at the same ref, and never from this tree", async () => {
  const uses = `o/r/.github/workflows/x.yml@${SHA}`;
  const remote: Record<string, string> = {
    [uses]: "on: workflow_call\njobs:\n  next:\n    uses: ./.github/workflows/called.yml\n",
    [`o/r/.github/workflows/called.yml@${SHA}`]: CALLED.replace("    timeout-minutes: 5\n", ""),
  };
  const tree = { [CI]: GOOD.replace("uses: ./.github/workflows/called.yml", `uses: ${uses}`), ".github/workflows/called.yml": CALLED };
  const { message } = await checkWorkflowTree(tree, async (called) => remote[called] ?? assert.fail(called));
  assert.match(message, /changeset: calls o\/r.*: in its job inner: no timeout-minutes/);
});

test("end-run: a must-finish job's end job runs when the run is not cancelled, and every end job names the same jobs", async () => {
  const named = GOOD.replace(WITH, "with: { failed-job: checks, must-finish: checks }").replace("with: { failed-job: changeset }", "with: { failed-job: changeset, must-finish: checks }");
  const tree = { [CI]: named, ".github/workflows/called.yml": CALLED };
  assert.match((await checkWorkflowTree(tree, noCalls)).message, /end-checks: its if is not exactly `github\.event_name == 'pull_request' && !cancelled\(\)`/);
  const kept = { ...tree, [CI]: named.replace(enderIf("checks"), "github.event_name == 'pull_request' && !cancelled()") };
  assert.deepEqual((await checkWorkflowTree(kept, noCalls)).problems, []);
  const differs = { ...tree, [CI]: kept[CI].replace("failed-job: changeset, must-finish: checks", "failed-job: changeset") };
  assert.match((await checkWorkflowTree(differs, noCalls)).message, /end-changeset: its must-finish differs/);
  const unknown = { ...tree, [CI]: GOOD.replace(WITH, "with: { failed-job: checks, must-finish: trace }") };
  assert.match((await checkWorkflowTree(unknown, noCalls)).message, /must-finish names trace, which is no job/);
});

test("end-run: a workflow with a gate on a pull request must end its runs, and one with neither is not asked", async () => {
  const plain = "on: pull_request\nconcurrency: { group: \"${{ github.ref }}\", cancel-in-progress: true }\njobs:\n  a:\n    runs-on: x\n    timeout-minutes: 5\n";
  assert.deepEqual((await checkWorkflowTree({ [CI]: plain }, noCalls)).problems, []);
  assert.match((await checkWorkflowTree({ [CI]: plain.replace("  a:", "  gate:") }, noCalls)).message, /\[end-run\].*gate: its if is not exactly/);
});

test("end-run: a workflow with a gate that only the merge queue starts is not asked to end its runs, since none is ended there", async () => {
  const queueOnly = "on: merge_group\njobs:\n  gate:\n    runs-on: x\n    timeout-minutes: 5\n";
  assert.deepEqual((await checkWorkflowTree({ [CI]: queueOnly }, noCalls)).problems, []);
});

test("a called workflow is read from raw.githubusercontent.com at its ref, three times before it is given up", async () => {
  const uses = `o/r/.github/workflows/x.yml@${SHA}`;
  assert.equal(rawUrlOf(uses), `https://raw.githubusercontent.com/o/r/${SHA}/.github/workflows/x.yml`);
  assert.throws(() => rawUrlOf("docker://alpine"), /cannot be read/);
  let tries = 0;
  const flaky = (async () => (++tries < 3 ? new Response("", { status: 503 }) : new Response("body"))) as typeof fetch;
  assert.equal(await fetchCalled(uses, flaky), "body");
  await assert.rejects(fetchCalled(uses, (async () => new Response("", { status: 404 })) as typeof fetch), /after 3 tries: HTTP 404/);
});

const week = (seconds: number) => Array.from({ length: 3 }, () => ({
  name: "demo", conclusion: "success", started_at: "2027-01-01T00:00:00Z", completed_at: new Date(Date.parse("2027-01-01T00:00:00Z") + seconds * 1000).toISOString(),
}));

/** An API whose runs of the week before hold `before` and whose runs of the last week hold `recent`. */
function apiOf(before: ReturnType<typeof week>, recent: ReturnType<typeof week>): Reads["api"] {
  let reads = 0;
  return () => (path) => {
    if (path.includes("/workflows/")) return { workflow_runs: [{ id: ++reads % 2 === 1 ? 1 : 2 }] };
    return { jobs: path.startsWith("actions/runs/1/") ? before : recent };
  };
}

async function command(tree: Record<string, string>, argv: string[], api: Reads["api"] = apiOf([], [])) {
  const root = mkdtempSync(join(tmpdir(), "workflow-check-"));
  try {
    mkdirSync(join(root, ".github/workflows"), { recursive: true });
    for (const [path, text] of Object.entries(tree)) writeFileSync(join(root, path), text);
    const out: string[] = [];
    const output = { log: (line: string) => out.push(line), error: (line: string) => out.push(line) };
    const code = await main(["--root", root, ...argv], output, { readCalled: noCalls, api });
    const text = tree[CI] === undefined ? "" : readFileSync(join(root, CI), "utf8");
    return { code, out: out.join("\n"), text };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

const GOOD_TREE = { [CI]: GOOD, ".github/workflows/called.yml": CALLED };

test("the command exits 0 clean, 1 on a problem, and 2 on no workflow, bad YAML or an unknown argument", async () => {
  assert.equal((await command(GOOD_TREE, [])).code, 0);
  const problem = await command({ ...GOOD_TREE, [CI]: GOOD.replace("    timeout-minutes: 15\n", "") }, []);
  assert.equal(problem.code, 1);
  assert.match(problem.out, /\[limit\] \.github\/workflows\/ci\.yml: checks: no timeout-minutes/);
  assert.equal((await command({}, [])).code, 2);
  assert.equal((await command({ [CI]: "jobs: [" }, [])).code, 2);
  assert.equal((await command(GOOD_TREE, ["--wirte"])).code, 2);
});

test("a job that takes much longer than a week before is warned about, and does not fail the check", async () => {
  const slower = await command(GOOD_TREE, [], apiOf(week(600), week(1200)));
  assert.equal(slower.code, 0);
  assert.match(slower.out, /\[slower\] \.github\/workflows\/ci\.yml: demo: took 20\.0 minutes in the last week and 10\.0 minutes the week before/);
  for (const [before, now] of [[600, 840], [60, 150]]) {
    assert.doesNotMatch((await command(GOOD_TREE, [], apiOf(week(before), week(now)))).out, /slower/, `${before} to ${now}`);
  }
  assert.doesNotMatch((await command(GOOD_TREE, [], apiOf(week(600).slice(1), week(1200)))).out, /slower/, "two runs are too few");
});

test("job times that cannot be read are said to be unread, and do not fail the check", async () => {
  const result = await command(GOOD_TREE, [], () => () => { throw new Error("gh: not logged in"); });
  assert.equal(result.code, 0);
  assert.match(result.out, /job times were not read.*gh: not logged in/);
});

const UNLIMITED = `on: push
jobs:
  build:   # the build
    runs-on: ubuntu-latest
    steps: [{ run: "true" }]
  test:
    name: test (\${{ matrix.os }})
    runs-on:
      - self-hosted
      - linux
    steps: [{ run: "true" }]
  fresh:
    runs-on: ubuntu-latest # new
    steps: [{ run: "true" }]
`;

test("--write takes a workflow GitHub does not know yet as never run, and stops on any other failure", async () => {
  const failing = (stderr: string): Reads["api"] => () => () => { throw Object.assign(new Error("gh failed"), { stderr }); };
  const tree = { [CI]: "on: push\njobs:\n  a:\n    runs-on: x\n" };
  assert.match((await command(tree, ["--write"], failing("gh: Not Found (HTTP 404)"))).text, /timeout-minutes: 30 # no run measured yet/);
  const refused = await command(tree, ["--write"], failing("gh: rate limit (HTTP 403)"));
  assert.deepEqual([refused.code, refused.text], [2, tree[CI]]);
});

test("--write refuses a job written in braces rather than break the file", async () => {
  const braces = "on: push\njobs:\n  a: {\n    runs-on: x,\n    steps: []\n  }\n";
  const result = await command({ [CI]: braces }, ["--write"]);
  assert.equal(result.code, 2);
  assert.match(result.out, /written in braces/);
  assert.equal(result.text, braces);
});

test("--write does not time a job whose name is all expression by the other jobs' times", async () => {
  const api: Reads["api"] = () => (path) => (path.includes("/workflows/") ? { workflow_runs: [{ id: 7 }] } : { jobs: week(1200) });
  const result = await command({ [CI]: "on: push\njobs:\n  a:\n    name: ${{ matrix.n }}\n    runs-on: x\n" }, ["--write"], api);
  assert.match(result.text, /timeout-minutes: 30 # no run measured yet/);
});

test("--write adds a limit under runs-on from the job's real times, keeps the comments, and marks a job never measured", async () => {
  const ran = (name: string, minutes: number) => ({
    name, conclusion: "success", started_at: "2027-01-01T00:00:00Z", completed_at: new Date(Date.parse("2027-01-01T00:00:00Z") + minutes * 60_000).toISOString(),
  });
  const api: Reads["api"] = () => (path) => (path.includes("/workflows/")
    ? { workflow_runs: [{ id: 7 }] }
    : { jobs: [ran("build", 0.5), ran("build", 4), ran("test (linux)", 30), ran("test (mac)", 2)] });
  const result = await command({ [CI]: UNLIMITED }, ["--write"], api);
  assert.equal(result.code, 0, result.out);
  assert.equal(result.text, UNLIMITED
    .replace("runs-on: ubuntu-latest\n", "runs-on: ubuntu-latest\n    timeout-minutes: 15\n")
    .replace("      - linux\n", "      - linux\n    timeout-minutes: 60\n")
    .replace("# new\n", "# new\n    timeout-minutes: 30 # no run measured yet\n"));
  const again = await command({ [CI]: result.text }, ["--write"], api);
  assert.equal(again.text, result.text, "a limit that is there is not changed");
});
