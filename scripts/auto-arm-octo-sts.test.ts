// no-token: none -- reads this repository's committed workflows and policy, matches the policy's patterns against claim values measured on a11ign/a11ign#4191, and parses inline fixtures.
/**
 * a11ign/a11ign#4199: `auto-arm.yml` ARMS WITH AN OCTO STS TOKEN, AND THE POLICY BEHIND IT HOLDS ONLY WHAT ARMING NEEDS. A11-536: AND ONLY `main`'s COPY MINTS.
 *
 * Three halves, each with the control that shows it can fail (the original is a11ign/a11ign#4198's `auto-arm-octo-sts.test.ts`):
 *   - the POLICY (`.github/chainguard/auto-arm.sts.yaml`): grants pull-request write, contents write and workflows write (A11-203) and nothing else, and
 *     its patterns accept the `push` and `workflow_dispatch` claims of main's copy of this workflow and refuse the ones that are not, the
 *     `pull_request_target` claims included (GitHub never starts that trigger on a public repository since 2026-12-04, and the chairman left that on).
 *     Octo STS matches every pattern against the WHOLE claim (v0.11.2 README), which `fullMatch` reproduces.
 *   - the WORKFLOW: `arm` and `arm-approved` each mint before they use, hold `id-token: write` and no other write, and no step falls back to
 *     `github.token`; `relay` is the one job that rides a pull-request event, and it mints nothing. The jobs' `if:` expressions are EVALUATED, event by event,
 *     so which events reach which job is read off the file and not off its text.
 *   - THE GUARD: no workflow in this repository declares `pull_request_target`, so a new copy of the trigger is red in the pull request that adds it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parse as parseYaml } from "yaml";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const read = (path: string) => readFileSync(`${ROOT}${path}`, "utf8");
const withoutComments = (text: string) => text.split("\n").filter((line) => !/^\s*#/.test(line)).join("\n");

const fullMatch = (pattern: string, value: string) => new RegExp(`^(?:${pattern})$`).test(value);

type Policy = { issuer: string; subject_pattern: string; claim_pattern: Record<string, string>; permissions: Record<string, string> };
type Claims = { sub: string; job_workflow_ref: string; event_name: string };

const REPOSITORY_SUB = "repo:hey-proxie@365637711/toolchain@1405342348";
const WORKFLOW = "hey-proxie/toolchain/.github/workflows/auto-arm.yml";

const policyText = read(".github/chainguard/auto-arm.sts.yaml");
const POLICY = parseYaml(policyText) as Policy;

/** Whether a policy would mint for a token with these claims: the subject and EVERY claim the policy names must match. */
function mints(policy: Policy, claims: Claims): boolean {
  return fullMatch(policy.subject_pattern, claims.sub)
    && Object.entries(policy.claim_pattern).every(([name, pattern]) => fullMatch(pattern, claims[name as keyof Claims] ?? ""));
}

test("a11ign/a11ign#4199: the policy grants pull-request write, contents write and workflows write, and nothing else (A11-203 added `workflows: write`)", () => {
  assert.deepEqual(POLICY.permissions, { pull_requests: "write", contents: "write", workflows: "write" });
});

test("A11-536: the policy binds exactly the workflow ref and the event, and the event is push or workflow_dispatch", () => {
  assert.deepEqual(Object.keys(POLICY.claim_pattern).sort(), ["event_name", "job_workflow_ref"], "a deleted claim is a widened policy");
  assert.equal(POLICY.claim_pattern.event_name, "push|workflow_dispatch");
  assert.equal(POLICY.subject_pattern, `${REPOSITORY_SUB}:ref:refs/heads/main`, "the subject is main's own, with no pull_request alternative");
});

test("a11ign/a11ign#4199 (A11-536): the policy mints for the two runs of main's copy of this workflow and refuses the ones that are not its own", () => {
  const sub = (tail: string) => `${REPOSITORY_SUB}:${tail}`;
  const accepted = [
    ["push on main", { sub: sub("ref:refs/heads/main"), job_workflow_ref: `${WORKFLOW}@refs/heads/main`, event_name: "push" }],
    ["workflow_dispatch on main", { sub: sub("ref:refs/heads/main"), job_workflow_ref: `${WORKFLOW}@refs/heads/main`, event_name: "workflow_dispatch" }],
  ] as const;
  for (const [label, claims] of accepted) assert.ok(mints(POLICY, claims), `${label} must mint`);

  const refused = [
    ["another workflow in this repository", { sub: sub("ref:refs/heads/main"), job_workflow_ref: "hey-proxie/toolchain/.github/workflows/ci.yml@refs/heads/main", event_name: "push" }],
    ["a dispatch on another branch", { sub: sub("ref:refs/heads/agent/x"), job_workflow_ref: `${WORKFLOW}@refs/heads/agent/x`, event_name: "workflow_dispatch" }],
    // THE GAP a11ign/a11ign#4287's REVIEW CLOSED: a branch's own copy of the file must not mint, whatever its sub says.
    ["pull_request, the branch's copy of the file", { sub: sub("pull_request"), job_workflow_ref: `${WORKFLOW}@refs/pull/12/merge`, event_name: "pull_request" }],
    // An approving review runs the branch's copy too, which is why `relay` mints nothing and hands the number to a dispatch on main.
    ["pull_request_review, the branch's copy of the file", { sub: sub("pull_request"), job_workflow_ref: `${WORKFLOW}@refs/pull/12/merge`, event_name: "pull_request_review" }],
    // A11-536: `pull_request_target` ran `main`'s copy, and it was the one event this policy admitted besides the two above. GitHub no longer starts it.
    ["pull_request_target, main's copy (no longer admitted)", { sub: sub("pull_request"), job_workflow_ref: `${WORKFLOW}@refs/heads/main`, event_name: "pull_request_target" }],
    ["pull_request_target claims carrying a branch's workflow ref", { sub: sub("pull_request"), job_workflow_ref: `${WORKFLOW}@refs/pull/12/merge`, event_name: "pull_request_target" }],
    // `event_name` is the ONLY claim that differs in the next three: `sub` and `job_workflow_ref` are exactly main's copy's. A policy with no `event_name` claim mints for all of them.
    ["main's copy on a schedule", { sub: sub("ref:refs/heads/main"), job_workflow_ref: `${WORKFLOW}@refs/heads/main`, event_name: "schedule" }],
    ["main's copy on a workflow_run", { sub: sub("ref:refs/heads/main"), job_workflow_ref: `${WORKFLOW}@refs/heads/main`, event_name: "workflow_run" }],
    ["main's copy on a pull_request_target that presented main's ref", { sub: sub("ref:refs/heads/main"), job_workflow_ref: `${WORKFLOW}@refs/heads/main`, event_name: "pull_request_target" }],
    ["a pull-request subject on main's copy, whatever the event", { sub: sub("pull_request"), job_workflow_ref: `${WORKFLOW}@refs/heads/main`, event_name: "push" }],
    ["another repository's id", { sub: "repo:hey-proxie@365637711/other@1:ref:refs/heads/main", job_workflow_ref: `${WORKFLOW}@refs/heads/main`, event_name: "push" }],
    ["the name-form subject, which never matches (a11ign/a11ign#4191)", { sub: "repo:hey-proxie/toolchain:ref:refs/heads/main", job_workflow_ref: `${WORKFLOW}@refs/heads/main`, event_name: "push" }],
    ["a workflow file merely ending the same way", { sub: sub("ref:refs/heads/main"), job_workflow_ref: `${WORKFLOW}.evil@refs/heads/main`, event_name: "push" }],
    ["a workflow file whose dot is any character (the dots are escaped)", { sub: sub("ref:refs/heads/main"), job_workflow_ref: "hey-proxie/toolchain/xgithub/workflows/auto-arm.yml@refs/heads/main", event_name: "push" }],
  ] as const;
  for (const [label, claims] of refused) assert.ok(!mints(POLICY, claims), `${label} must NOT mint`);
});

test("a11ign/a11ign#4199 POSITIVE CONTROL for the matcher: a policy widened to any subject mints for what the real one refuses", () => {
  const widened = { ...POLICY, subject_pattern: ".*" };
  const claims = { sub: "repo:evil@1/evil@2:pull_request", job_workflow_ref: `${WORKFLOW}@refs/heads/main`, event_name: "push" };
  assert.ok(mints(widened, claims), "the matcher must be able to say yes");
  assert.ok(!mints(POLICY, claims), "and the real policy says no");
});

type Step = { id?: string; uses?: string; with?: Record<string, string>; env?: Record<string, string>; run?: string };
type Job = { if?: string; permissions?: Record<string, string>; steps: Step[]; concurrency?: { group: string; "cancel-in-progress": boolean } };
type Trigger = { types?: string[]; branches?: string[] } | null;
const workflow = () => parseYaml(read(".github/workflows/auto-arm.yml")) as { on: Record<string, Trigger>; jobs: Record<string, Job> };
const jobs = () => workflow().jobs;
const MINTING_JOBS = ["arm", "arm-approved"] as const;

test("a11ign/a11ign#4199: arm and arm-approved mint the token for this identity, before the step that uses it, with a pinned action and no other write", () => {
  for (const name of MINTING_JOBS) {
    const job = jobs()[name]!;
    const mint = job.steps.findIndex((s) => s.uses?.startsWith("octo-sts/action@"));
    assert.ok(mint >= 0, `${name} must mint with octo-sts/action`);
    assert.equal(job.steps[mint]!.with?.identity, "${{ env.OCTO_STS_IDENTITY }}", `${name} must ask for the identity the workflow's env names, which defaults to auto-arm`);
    assert.match(job.steps[mint]!.uses!, /^octo-sts\/action@[0-9a-f]{40}$/, `${name}: pin the commit, not the movable tag`);
    const user = job.steps.findIndex((s) => s.env?.GH_TOKEN?.includes(`steps.${job.steps[mint]!.id}.outputs.token`));
    assert.ok(user > mint, `${name}: the step that reads the token must come AFTER the one that mints it`);
    const grant = job.permissions!;
    const writesBesidesOidc = Object.keys(grant).filter((permission) => permission !== "id-token" && grant[permission] !== "read");
    assert.equal(grant["id-token"], "write", `${name} holds the OIDC request`);
    assert.deepEqual(writesBesidesOidc, [], `${name}: the writes come from the minted token, not GITHUB_TOKEN`);
  }
});

/**
 * `relay` is the one job that holds `github.token`, ON PURPOSE (a11ign/a11ign#4969, a11ign/a11ign#5045): a pull-request event and a review run the BRANCH'S copy
 * of this file, so nothing that mints may ride them, and the dispatch to `main`'s copy needs only `actions: write` on the job's own token. It is cut
 * out before the pins below read the minting jobs, and pinned on its own after them.
 */
const RELAY_JOB = /^ {2}relay:\n(?:(?: {4,}.*)?\n)*/m;

test("a11ign/a11ign#4199: the minting jobs read no stored token and fall back to nothing", () => {
  const whole = withoutComments(read(".github/workflows/auto-arm.yml"));
  assert.match(whole, /github\.token/, "control: `relay` is where the token lives, so cutting it out below is not vacuous");
  const code = whole.replace(RELAY_JOB, "");
  assert.doesNotMatch(code, /^permissions:/m, "no workflow-level grant: the writes come from the minted token");
  assert.doesNotMatch(code, /write-all|(?:pull-requests|issues|actions):\s*write/, "no write on GITHUB_TOKEN beyond contents");
  assert.doesNotMatch(code, /secrets\.|github\.token|FALLBACK_TOKEN|BOT_TOKEN/, "no stored or fallback token");
  assert.doesNotMatch(code, /^ {2}token-reach:/m, "the probe of the stored token goes with the token");
});

/**
 * Evaluates the one shape of GitHub Actions expression these `if:`s use: `github.<path>` and `inputs.<name>` operands, single-quoted strings, `null`/`false`, `==`, `!=`,
 * `&&`, `||`, parentheses and `startsWith`. A missing path is `null`, and `==` coerces the way Actions does (null, '' and false are all 0), which
 * is why `github.event.inputs.pr == ''` is true on an event that has no inputs. `(inputs.base-branch || 'main')` is one operand: the caller's input, or the default
 * when the run is on this repository's own trigger and has none. `inputs` is `{}` there, as it is in Actions for a `pull_request` or `push` run.
 */
function evaluate(expression: string, github: Record<string, unknown>, inputs: Record<string, string> = {}): boolean {
  const atom = String.raw`(?:(?:github|inputs)(?:\.[A-Za-z_-]+)+|'[^']*'|false|null)`;
  const operand = String.raw`(?:\(${atom} \|\| ${atom}\)|${atom})`;
  const pathOf = (name: string) => {
    const [root, ...keys] = name.split(".");
    return keys.reduce<unknown>((value, key) => (value as Record<string, unknown> | null | undefined)?.[key], root === "inputs" ? inputs : github) ?? null;
  };
  const js = expression
    .replace(/\s+/g, " ")
    .replace(new RegExp(`(${operand}) (==|!=) (${operand})`, "g"), (_whole, left: string, op: string, right: string) => `${op === "!=" ? "!" : ""}eq(${left}, ${right})`)
    .replace(/(?:github|inputs)(?:\.[A-Za-z_-]+)+/g, (name) => `path(${JSON.stringify(name)})`);
  const coerce = (value: unknown) => (typeof value === "string" ? (value === "" ? 0 : Number(value)) : value === null ? 0 : Number(value));
  const eq = (a: unknown, b: unknown) => (typeof a === "string" && typeof b === "string" ? a.toLowerCase() === b.toLowerCase() : coerce(a) === coerce(b));
  const startsWith = (value: unknown, prefix: string) => typeof value === "string" && value.toLowerCase().startsWith(prefix.toLowerCase());
  return Boolean(new Function("path", "eq", "startsWith", `return (${js});`)(pathOf, eq, startsWith));
}

/** A pull-request event of this repository, as the `github` context presents it; each case overrides what it is about. */
const pullRequestEvent = (over: { action?: string; draft?: boolean; head?: string; labelName?: string; baseChanged?: boolean; actor?: string } = {}) => ({
  event_name: "pull_request",
  actor: over.actor ?? "a-person",
  repository: "hey-proxie/toolchain",
  event: {
    action: over.action ?? "opened",
    pull_request: { draft: over.draft ?? false, base: { ref: "main" }, head: { repo: { full_name: over.head ?? "hey-proxie/toolchain" } }, number: 76 },
    ...(over.labelName === undefined ? {} : { label: { name: over.labelName } }),
    ...(over.baseChanged ? { changes: { base: { ref: { from: "agent/x" } } } } : {}),
  },
});
const reviewEvent = (over: { state?: string; base?: string; head?: string; draft?: boolean } = {}) => ({
  event_name: "pull_request_review",
  actor: "a-reviewer",
  repository: "hey-proxie/toolchain",
  event: {
    action: "submitted",
    review: { state: over.state ?? "approved" },
    pull_request: { draft: over.draft ?? false, base: { ref: over.base ?? "main" }, head: { repo: { full_name: over.head ?? "hey-proxie/toolchain" } }, number: 76 },
  },
});
const dispatchEvent = (pr: string | null, ref = "refs/heads/main") => ({ event_name: "workflow_dispatch", actor: "a-person", repository: "hey-proxie/toolchain", ref, ref_name: ref.replace("refs/heads/", ""), event: { inputs: pr === null ? {} : { pr } } });
const pushEvent = () => ({ event_name: "push", actor: "a-person", repository: "hey-proxie/toolchain", ref: "refs/heads/main", event: {} });

type Gated = Job & { if: string };
const gated = (name: string) => jobs()[name] as Gated;
const runs = (job: string, github: Record<string, unknown>, inputs: Record<string, string> = {}) => evaluate(gated(job).if, github, inputs);

test("A11-536 POSITIVE CONTROL for the evaluator: it says yes and no, and reads Actions' null coercion", () => {
  assert.equal(evaluate("github.event_name == 'push' || github.event.inputs.pr == ''", pushEvent()), true);
  assert.equal(evaluate("github.event_name == 'x' && github.event.inputs.pr == ''", pushEvent()), false);
  assert.equal(evaluate("github.event.inputs.pr == ''", pullRequestEvent()), true, "an absent input is null, which equals ''");
  assert.equal(evaluate("github.event.changes.base != null", pullRequestEvent()), false);
  assert.equal(evaluate("github.event.changes.base != null", pullRequestEvent({ baseChanged: true })), true);
  assert.equal(evaluate("startsWith(github.event.label.name, 'hold:')", pullRequestEvent({ labelName: "hold:ceo" })), true);
  assert.equal(evaluate("startsWith(github.event.label.name, 'hold:')", pullRequestEvent({ labelName: "bug" })), false);
  assert.equal(evaluate("github.ref_name == (inputs.base-branch || 'main')", { ref_name: "main" }), true, "no input: the default");
  assert.equal(evaluate("github.ref_name == (inputs.base-branch || 'main')", { ref_name: "main" }, { "base-branch": "trunk" }), false, "an input replaces the default");
  assert.equal(evaluate("github.ref_name == (inputs.base-branch || 'main')", { ref_name: "trunk" }, { "base-branch": "trunk" }), true);
});

test("A11-536: the workflow no longer triggers on pull_request_target, and its pull_request trigger carries relay's events and the base filter", () => {
  const on = workflow().on;
  assert.ok(!("pull_request_target" in on), "GitHub never starts pull_request_target on a public repository; the minting jobs ride push and workflow_dispatch");
  assert.deepEqual(on.pull_request?.branches, ["main"]);
  assert.deepEqual(on.pull_request?.types, ["opened", "ready_for_review", "reopened", "synchronize", "edited", "unlabeled"]);
  assert.deepEqual(on.pull_request_review?.types, ["submitted"]);
  assert.ok("push" in on && "workflow_dispatch" in on, "push (the sweep) and workflow_dispatch (arm-approved, the sweep's manual kick) stay");
});

test("A11-536: the minting jobs never run the branch's copy of the file", () => {
  const branchsCopy = [pullRequestEvent(), pullRequestEvent({ action: "synchronize" }), pullRequestEvent({ draft: true }), reviewEvent(), reviewEvent({ state: "commented" })];
  for (const name of MINTING_JOBS) {
    for (const event of branchsCopy) assert.equal(runs(name, event), false, `${name} must not run on ${event.event_name} (${event.event.action}): that is the branch's copy`);
  }
});

test("A11-536: arm (the sweep) runs on a push to main and on a dispatch that names no pull request, and on nothing else", () => {
  assert.equal(runs("arm", pushEvent()), true);
  assert.equal(runs("arm", dispatchEvent("")), true, "a dispatch with an empty pr input is the manual kick");
  assert.equal(runs("arm", dispatchEvent(null)), true, "and so is one with no input at all");
  assert.equal(runs("arm", dispatchEvent("76")), false, "a dispatch that names a pull request is arm-approved's");
  assert.equal(runs("arm", pullRequestEvent()), false, "the sweep mints, and a pull request's event is the branch's copy");
  assert.equal(runs("arm", reviewEvent()), false);
});

test("A11-536: relay hands over an approving review and a ready pull request, and does nothing for a draft, a fork, or an edit that is not a base change", () => {
  const yes = [
    ["an approving review", reviewEvent()],
    ["an approving review of a draft", reviewEvent({ draft: true })],
    ["opened", pullRequestEvent()], ["ready_for_review", pullRequestEvent({ action: "ready_for_review" })], ["reopened", pullRequestEvent({ action: "reopened" })],
    ["synchronize", pullRequestEvent({ action: "synchronize" })],
    ["edited with a base change", pullRequestEvent({ action: "edited", baseChanged: true })],
    ["unlabeled for a hold: label", pullRequestEvent({ action: "unlabeled", labelName: "hold:ceo" })],
    ["a pull-request event Dependabot started (the expression has no actor clause)", pullRequestEvent({ action: "synchronize", actor: "dependabot[bot]" })],
  ] as const;
  for (const [label, event] of yes) assert.equal(runs("relay", event), true, `relay must run on ${label}`);
  const no = [
    ["a CHANGES_REQUESTED review", reviewEvent({ state: "changes_requested" })],
    ["a COMMENTED review", reviewEvent({ state: "commented" })],
    ["an approving review of a pull request whose base is not main", reviewEvent({ base: "agent/x" })],
    ["an approving review of a fork's head", reviewEvent({ head: "someone/toolchain" })],
    ["a draft", pullRequestEvent({ draft: true })],
    ["a fork's pull request", pullRequestEvent({ head: "someone/toolchain" })],
    ["edited without a base change (a retitle)", pullRequestEvent({ action: "edited" })],
    ["unlabeled for a label that is not a hold", pullRequestEvent({ action: "unlabeled", labelName: "bug" })],
    ["a push", pushEvent()], ["a workflow_dispatch", dispatchEvent("76")],
  ] as const;
  for (const [label, event] of no) assert.equal(runs("relay", event), false, `relay must NOT run on ${label}`);
});

test("A11-536: relay holds one concurrency group per pull request, newest wins, and mints nothing", () => {
  const relay = gated("relay");
  assert.equal(relay.concurrency?.group, "auto-arm-relay-${{ github.event.pull_request.number }}");
  assert.equal(relay.concurrency?.["cancel-in-progress"], true);
  assert.deepEqual(relay.permissions, { actions: "write" }, "relay runs the branch's copy of the file: no id-token, no write beyond dispatching");
  assert.ok(!relay.steps.some((s) => s.uses?.startsWith("octo-sts/action@")), "relay must not mint: it runs on the branch's merge ref");
  const code = withoutComments(read(".github/workflows/auto-arm.yml"));
  const relayText = RELAY_JOB.exec(code)?.[0];
  assert.ok(relayText, "auto-arm.yml must carry a `relay` job: it is what an approving review reaches");
  assert.doesNotMatch(relayText, /octo-sts|id-token|identity:|secrets\./, "relay mints nothing: the event runs the branch's copy, which the policy cannot bind to main");
  assert.match(relayText, /GH_TOKEN: \$\{\{ github\.token \}\}/, "relay dispatches with the job's own token, the one a dispatch is allowed to start a run with");
  assert.equal(code.match(/github\.token/g)?.length, 1, "no job other than relay reads github.token");
});

test("a11ign/a11ign#4969: an approving review reaches arming only through `relay`, which mints nothing, and `arm-approved`, which runs as main's dispatch", () => {
  const handOff = gated("relay").steps.map((s) => s.run ?? "").join("\n");
  assert.match(handOff, /gh workflow run "\$CALLER_WORKFLOW" .*--ref "\$BASE_BRANCH"/, "the hand-off must name the base branch's copy of the caller's file");
  // Before this lands `main` declares no `pr` input and the dispatch answers 422; that is no failure of the pull request, and the only one forgiven.
  assert.match(handOff, /\*"Unexpected inputs provided"\*\) .*exit 0 ;;/, "a main that does not declare the input yet is a notice, not a red check");
  assert.match(handOff, /esac\n\s*echo "\$out" >&2\n\s*exit 1/, "every OTHER refusal of the dispatch stays red");

  assert.equal(runs("arm-approved", dispatchEvent("76")), true);
  assert.equal(runs("arm-approved", dispatchEvent("")), false, "a dispatch that names no pull request is the sweep's");
  assert.equal(runs("arm-approved", dispatchEvent("76", "refs/heads/agent/x")), false, "the policy pins main, and the job must say so before it fails a mint");
  assert.match(gated("arm-approved").if, /github\.ref_name == \(inputs\.base-branch \|\| 'main'\)/);
  assert.equal(runs("arm-approved", { ...dispatchEvent("76"), ref: "refs/tags/main" }), false, "a tag that happens to be named main is not the branch");
});

/**
 * HEY-190, A CALLER'S RUN: `auto-arm.yml` is callable (`workflow_call`), with five inputs that each default to what this repository runs on. A run on this repository's own
 * trigger has no inputs, so every use of one carries the default as a fallback, and the two must agree or this repository's runs would change under a caller's feet.
 */
const CALL_INPUTS = { "base-branch": "BASE_BRANCH", "hold-label-prefix": "HOLD_LABEL_PREFIX", "octo-sts-identity": "OCTO_STS_IDENTITY", "caller-workflow": "CALLER_WORKFLOW", "merge-method": "MERGE_METHOD" } as const;
/** The one input whose own-trigger fallback is not its default: this repository allows merge commits only, so its own runs keep `--merge`, and a caller that omits the input gets the plan's `squash`. */
const OWN_TRIGGER_FALLBACK: Record<string, string> = { "merge-method": "merge" };
type CallInput = { type: string; default: string; description: string };
const callInputs = () => (workflow().on.workflow_call as unknown as { inputs: Record<string, CallInput> }).inputs;
const workflowEnv = () => (parseYaml(read(".github/workflows/auto-arm.yml")) as { env: Record<string, string> }).env;

test("HEY-190: workflow_call declares the five inputs, each a described string with a default, and the env falls back to exactly that default", () => {
  assert.deepEqual(Object.keys(callInputs()), Object.keys(CALL_INPUTS));
  for (const [input, variable] of Object.entries(CALL_INPUTS)) {
    const declared = callInputs()[input]!;
    assert.equal(declared.type, "string", `${input} is a string`);
    assert.ok(declared.description.length > 20, `${input} is described`);
    assert.equal(workflowEnv()[variable], `\${{ inputs.${input} || '${OWN_TRIGGER_FALLBACK[input] ?? declared.default}' }}`, `${variable} falls back to ${OWN_TRIGGER_FALLBACK[input] ? "this repository's own value" : `${input}'s own default`}`);
  }
  assert.deepEqual(Object.fromEntries(Object.entries(callInputs()).map(([name, input]) => [name, input.default])),
    { "base-branch": "main", "hold-label-prefix": "hold:", "octo-sts-identity": "auto-arm", "caller-workflow": "auto-arm.yml", "merge-method": "squash" },
    "the defaults are what this repository ran on before the file was callable, except merge-method, which is the neutral default for a caller");
  assert.equal(workflowEnv().MERGE_METHOD, "${{ inputs.merge-method || 'merge' }}", "and this repository's own triggers keep the flag the file always passed");
});

test("HEY-190: a caller's base-branch and hold-label-prefix reach the `if:`s of relay and arm-approved, and the defaults still hold without them", () => {
  const caller = { "base-branch": "trunk", "hold-label-prefix": "blocked/" };
  assert.equal(runs("relay", reviewEvent({ base: "trunk" }), caller), true, "an approving review of a pull request against the caller's base is relayed");
  assert.equal(runs("relay", reviewEvent({ base: "main" }), caller), false, "and one against main is not, when the caller's base is trunk");
  assert.equal(runs("relay", reviewEvent({ base: "trunk" })), false, "with no input the base is main, so trunk is not relayed");
  assert.equal(runs("relay", pullRequestEvent({ action: "unlabeled", labelName: "blocked/legal" }), caller), true, "lifting the caller's hold relays");
  assert.equal(runs("relay", pullRequestEvent({ action: "unlabeled", labelName: "hold:ceo" }), caller), false, "the default hold prefix is not a hold for this caller");
  assert.equal(runs("arm-approved", dispatchEvent("76", "refs/heads/trunk"), caller), true, "a dispatch on the caller's base arms");
  assert.equal(runs("arm-approved", dispatchEvent("76", "refs/heads/main"), caller), false, "a dispatch on main does not, when the base is trunk");
});

test("HEY-190: no step names main, hold: or the auto-arm identity outside the defaults, so an input is read everywhere it should be", () => {
  const code = withoutComments(read(".github/workflows/auto-arm.yml")).replace(/^env:\n(?: {2}.*\n)+/m, "").replace(/^ {2}workflow_call:\n(?: {4,}.*\n)+/m, "");
  for (const literal of [/--base main/, /--ref main/, /startswith\("hold:"\)/, /identity: auto-arm/, /--auto --merge/, /baseRefName != "main"/]) {
    assert.doesNotMatch(code, literal, `${literal} is a default written into a step`);
  }
});

/**
 * The policy a CALLER writes, as the header documents it. A called workflow's token names the CALLED file in `job_workflow_ref`, at the ref the caller pinned, and the
 * caller's repository in `sub`; the claim is a full-sha pin, so a branch or a tag of the toolchain never mints.
 */
const CALLED_POLICY: Policy = {
  issuer: "https://token.actions.githubusercontent.com",
  subject_pattern: "repo:example-org@100000001/widget@200000002:ref:refs/heads/main",
  claim_pattern: { job_workflow_ref: String.raw`hey-proxie/toolchain/\.github/workflows/auto-arm\.yml@[0-9a-f]{40}`, event_name: "push|workflow_dispatch" },
  permissions: { pull_requests: "write", contents: "write", workflows: "write" },
};

test("HEY-190: the header documents the policy a caller writes, and that policy mints for the called file at a full sha only", () => {
  const header = read(".github/workflows/auto-arm.yml").split("\nname: auto-arm")[0]!;
  for (const line of [`job_workflow_ref: ${CALLED_POLICY.claim_pattern.job_workflow_ref}`, "event_name: push|workflow_dispatch", "subject_pattern: repo:<owner>@<owner id>/<repo>@<repository id>:ref:refs/heads/main"]) {
    assert.ok(header.replace(/^# ?/gm, "").includes(line), `the header must document ${line}`);
  }
  const sha = "0123456789abcdef0123456789abcdef01234567";
  const called = (ref: string, over: Partial<Claims> = {}): Claims => ({ sub: "repo:example-org@100000001/widget@200000002:ref:refs/heads/main", job_workflow_ref: `hey-proxie/toolchain/.github/workflows/auto-arm.yml@${ref}`, event_name: "push", ...over });
  assert.ok(mints(CALLED_POLICY, called(sha)), "a push on the caller's main, running the called file at a full sha, mints");
  assert.ok(mints(CALLED_POLICY, called(sha, { event_name: "workflow_dispatch" })), "so does its dispatch");
  assert.ok(!mints(CALLED_POLICY, called("refs/heads/main")), "the toolchain's branch is not a pin");
  assert.ok(!mints(CALLED_POLICY, called("refs/tags/v0.18.0")), "nor is a tag");
  assert.ok(!mints(CALLED_POLICY, called(sha.slice(0, 39))), "nor a short sha");
  assert.ok(!mints(CALLED_POLICY, called(sha, { event_name: "pull_request" })), "a pull_request run does not mint");
  assert.ok(!mints(CALLED_POLICY, called(sha, { sub: "repo:example-org@100000001/widget@200000002:pull_request" })), "nor does a pull-request subject");
  assert.ok(!mints(CALLED_POLICY, called(sha, { job_workflow_ref: `hey-proxie/toolchain/.github/workflows/ci.yml@${sha}` })), "nor another file of the toolchain");
});

/**
 * A11-536, THE GUARD: NO WORKFLOW HERE MAY TRIGGER ON `pull_request_target`, AND A NEW ONE IS RED IN THE PULL REQUEST THAT ADDS IT.
 *
 * Since 2026-12-04 18:29Z GitHub refuses to start `pull_request_target` on a public repository unless an Actions policy allows it
 * (https://gh.io/securely-using-pull_request_target): every run ends `startup_failure` with no job, and nothing on the pull request says why. The pattern that
 * replaces it is a non-minting `relay` job on `pull_request` that dispatches `main`'s copy (this file), or `workflow_run` of `ci` (`dependabot-auto.yml`).
 *
 * WHAT COUNTS. A workflow whose PARSED `on` carries a `pull_request_target` key, in any of the three shapes GitHub accepts (a string, a list or a map). It is a
 * parse and not a grep: a comment, a string or an `if:` expression that names the trigger is a mention, and `auto-arm.yml` explains the removal in exactly such
 * comments. No file is exempt: `dependabot-auto.yml` is generated by this repository and emits none (A11-534).
 */
const TRIGGER = "pull_request_target";
/** A floor, not a count: an `offenders` list of `[]` over an empty or wrong directory would pass for the wrong reason. */
const MIN_WORKFLOWS = 5;

/** The trigger names a workflow's `on` declares, whichever of the three forms it is written in. A file that does not parse throws: it is never "no triggers". */
function triggersOf(text: string): string[] {
  const on = (parseYaml(text) as { on?: unknown } | null)?.on;
  if (typeof on === "string") return [on];
  if (Array.isArray(on)) return on.map(String);
  if (on !== null && typeof on === "object") return Object.keys(on);
  return [];
}

const declaresTrigger = (text: string): boolean => triggersOf(text).includes(TRIGGER);
const workflowFiles = () => readdirSync(`${ROOT}.github/workflows`).filter((name) => /\.ya?ml$/.test(name)).sort();

test("A11-536 POSITIVE CONTROL: the detector sees the trigger in each of the three forms GitHub accepts, and not in a comment, a string or an expression", () => {
  assert.ok(declaresTrigger("on:\n  pull_request_target:\n    types: [opened]\njobs: {}\n"), "the map form");
  assert.ok(declaresTrigger("on: [push, pull_request_target]\njobs: {}\n"), "the list form");
  assert.ok(declaresTrigger("on: pull_request_target\njobs: {}\n"), "the string form");
  assert.ok(!declaresTrigger("# pull_request_target: gone\non:\n  pull_request:\njobs:\n  a:\n    if: github.event_name != 'pull_request_target'\n    steps:\n      - run: echo pull_request_target\n"),
    "a comment, an `if:` expression and a string are mentions, not the trigger");
  assert.ok(!declaresTrigger("on:\n  pull_request_review:\n  workflow_run:\n    workflows: [pull_request_target]\njobs: {}\n"), "a value under another trigger is not a trigger");
});

test("A11-536: the guard reads this repository's workflows, not an empty directory", () => {
  assert.ok(workflowFiles().length >= MIN_WORKFLOWS, `expected at least ${MIN_WORKFLOWS} workflows in .github/workflows, read ${workflowFiles().length}`);
  assert.ok(workflowFiles().includes("auto-arm.yml"), "auto-arm.yml is the workflow this guard was written for, and it must be among those read");
});

test("A11-536: no workflow declares pull_request_target", () => {
  const offenders = workflowFiles().filter((name) => declaresTrigger(read(`.github/workflows/${name}`)));
  assert.deepEqual(offenders, [], `GitHub never starts pull_request_target on a public repository, so these never run: ${offenders.join(", ")}. Relay it through \`pull_request\` and a dispatch of main's copy (auto-arm.yml), or use workflow_run of ci (dependabot-auto.yml).`);
});
