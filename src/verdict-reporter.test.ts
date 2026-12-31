/**
 * #2541, moved from the source repository (a11ign/a11ign#3578): `verdictLine` reads a run the way rstest's own markdown report does not, and refuses zero.
 * the source repository's `test-verdict-line.test.ts` also drives REAL rstest runs through its shipped config; that half stays with the repository whose
 * config it is, and `rstest-config.test.ts` here pins where the reporter sits in the list. The real runs that are ended are in
 * `verdict-reporter-ended-run.test.ts` (HEY-577).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createPlannedFiles, type PlannedFiles } from "./planned-files.ts";
import { createVerdictReporter, FULL_REPORT_FLAG, verdictLine } from "./verdict-reporter.ts";

const THREE_TESTS = 3;
const file = (status: string) => ({ status });
const pass = (count: number) => Array.from({ length: count }, () => ({ status: "pass" }));

test("verdictLine reads a run the way the report does not (1)", () => {
  assert.equal(verdictLine({ results: [file("pass"), file("pass")], testResults: pass(THREE_TESTS) }), "VERDICT pass: 3 tests in 2 files");
  assert.equal(verdictLine({ results: [], testResults: [] }), "VERDICT REFUSED: 0 tests run");
  assert.equal(verdictLine({ results: [file("skip")], testResults: [{ status: "skip" }, { status: "todo" }] }),
    "VERDICT REFUSED: 0 tests run (2 skipped)");
  assert.equal(verdictLine({ results: [file("fail")], testResults: [{ status: "fail" }, { status: "pass" }] }),
    "VERDICT fail: 1 of 2 tests failed in 1 file");
  assert.equal(verdictLine({ results: [file("fail")], testResults: [] }), "VERDICT fail: 0 of 0 tests failed in 1 file, 1 file failed",
    "a file that failed to load has no failing test, and is still not a pass and not a refusal for emptiness");
  assert.equal(verdictLine({ results: [file("pass")], testResults: pass(1), unhandledErrors: [new Error("x")] }),
    "VERDICT fail: 0 of 1 test failed in 1 file, 1 unhandled error", "an error outside any test fails the run");
});

test("the reporter writes the verdict line and nothing else, with the hint after the line when one is given", () => {
  const written: string[] = [];
  const run = { results: [file("pass")], testResults: pass(1) };
  createVerdictReporter({ write: (text) => written.push(text) }).onTestRunEnd(run);
  createVerdictReporter({ hint: `full report: ${FULL_REPORT_FLAG}=1`, write: (text) => written.push(text) }).onTestRunEnd(run);
  assert.deepEqual(written, [
    "VERDICT pass: 1 test in 1 file\n",
    `VERDICT pass: 1 test in 1 file -- full report: ${FULL_REPORT_FLAG}=1\n`,
  ]);
});

const ONE_PASS = { results: [file("pass")], testResults: pass(1) };
const numbered = (count: number): string[] => Array.from({ length: count }, (_, index) => `f${String(index + 10)}.test.ts`);

test("a missing file is red and named, ahead of the failed count and the signal (HEY-577)", () => {
  assert.equal(verdictLine({ ...ONE_PASS, missing: ["c.test.ts"] }), "VERDICT fail: 1 of 2 files has no result: c.test.ts");
  assert.equal(verdictLine({ results: [file("fail")], testResults: [{ status: "fail" }], unhandledErrors: [new Error("x")],
    missing: ["b.test.ts", "c.test.ts"], signal: "SIGINT" }),
  "VERDICT fail: 2 of 3 files have no result: b.test.ts, c.test.ts, 1 of 1 test failed, 1 unhandled error, ended by SIGINT");
  assert.equal(verdictLine({ ...ONE_PASS, signal: "SIGTERM" }), "VERDICT fail: the run was ended by SIGTERM");
  assert.equal(verdictLine({ results: [], testResults: [], signal: "SIGTERM" }), "VERDICT fail: the run was ended by SIGTERM",
    "a signal outranks the refusal of an empty run");
});

test("the line names 20 missing files at most, then how many more", () => {
  const line = (count: number) => verdictLine({ ...ONE_PASS, missing: numbered(count) });
  assert.ok(line(20).endsWith("f29.test.ts"), line(20));
  assert.ok(line(22).endsWith("f29.test.ts and 2 more"), line(22));
});

/** What the reporter wrote for `run`, and the exit code it left. */
function report(run: Parameters<typeof verdictLine>[0], { expected = [], exitCode, quietWhenComplete = false }:
  { expected?: ReturnType<PlannedFiles["list"]>; exitCode?: number; quietWhenComplete?: boolean } = {}) {
  const written: string[] = [];
  const proc = { exitCode };
  createVerdictReporter({ write: (text) => written.push(text), planned: { list: () => expected }, root: "/r", proc, quietWhenComplete })
    .onTestRunEnd(run);
  return { written: written.join(""), exitCode: proc.exitCode };
}

const ran = (project: string, testPath: string) => ({ status: "pass", project, testPath });

test("a file is known by its project and its path, and each project that did not run it is named", () => {
  const run = { results: [ran("a b", "/r/x.test.ts")], testResults: pass(1) };
  assert.equal(report(run, { expected: [["a_b", "/r/x.test.ts"], ["c", "/r/x.test.ts"]], exitCode: 143 }).written,
    "VERDICT fail: 1 of 2 files has no result: x.test.ts (c), ended by SIGTERM\n");
});

test("a run that ends on its own does not read the planned files, which may hold files rstest left out (--changed)", () => {
  const left = report(ONE_PASS, { expected: [["rstest", "/r/x.test.ts"]] });
  assert.equal(left.written, "VERDICT pass: 1 test in 1 file\n");
  assert.equal(left.exitCode, undefined);
});

test("a red run that would exit 0 exits 1, and any other exit code stays", () => {
  const exitOf = (exitCode?: number) => {
    const proc = { exitCode };
    const reporter = createVerdictReporter({ write: () => {}, root: "/r", proc });
    reporter.onTestFileStart({ testPath: "/r/x.test.ts" });
    reporter.onTestRunEnd(ONE_PASS);
    return proc.exitCode;
  };
  assert.equal(exitOf(), 1);
  assert.equal(exitOf(143), 143);
  assert.equal(report(ONE_PASS).exitCode, undefined, "CONTROL: a complete run's exit code is left alone");
  assert.equal(report({ results: [], testResults: [] }).exitCode, undefined, "a refusal for zero tests is left to rstest");
});

test("only the exit codes of the signals rstest ends on are read as one", () => {
  const signalled = (exitCode: number) => report(ONE_PASS, { exitCode }).written;
  assert.equal(signalled(130), "VERDICT fail: the run was ended by SIGINT\n");
  assert.equal(signalled(148), "VERDICT fail: the run was ended by SIGTSTP\n");
  assert.equal(signalled(1), "VERDICT pass: 1 test in 1 file\n");
});

test("a quiet reporter speaks only for a run that stopped short", () => {
  const failed = { results: [file("fail")], testResults: [{ status: "fail" }] };
  assert.equal(report(failed, { quietWhenComplete: true }).written, "");
  assert.equal(report(failed, { quietWhenComplete: true, exitCode: 143 }).written, "VERDICT fail: the run was ended by SIGTERM\n");
});

test("a file that started and has no result is missing though no plan named it, and only in the run it started in", () => {
  const written: string[] = [];
  const reporter = createVerdictReporter({ write: (text) => written.push(text), root: "/r", proc: {} });
  reporter.onTestFileStart({ testPath: "/r/x.test.ts" });
  reporter.onTestRunEnd(ONE_PASS);
  reporter.onTestRunEnd(ONE_PASS);
  assert.deepEqual(written, ["VERDICT fail: 1 of 2 files has no result: x.test.ts\n", "VERDICT pass: 1 test in 1 file\n"]);
});

type Plugin = ReturnType<typeof createPlannedFiles>["plugin"];
type Api = Parameters<Plugin["setup"]>[0];
type Callbacks = Parameters<Api["modifyRspackConfig"]>[0];
type Exposed = Parameters<NonNullable<NonNullable<ReturnType<Api["useExposed"]>>["modifyRstestConfig"]>>[0];

/** Drive the plugin as the bundler does, for one environment. */
async function bundle(plugin: Plugin, name: string, entry: unknown, project?: Parameters<Exposed>[0]) {
  const config = { entry };
  const api: Api = {
    useExposed: () => project && { modifyRstestConfig: (callback: Exposed) => callback(project) },
    modifyRspackConfig: (callback: Callbacks) => callback(config, { environment: { name, config: { root: "/r" } } }),
  };
  plugin.setup(api);
  if (typeof config.entry === "function") await (config.entry as () => Promise<unknown>)();
}

test("watch mode's entry function is read at each build, and a split environment keeps its project's include", async () => {
  const planned = createPlannedFiles({ include: ["nothing"] });
  await bundle(planned.plugin, "p-environment-1", async () => ({ a: "/r/a.test.ts", setup: "/r/setup.ts" }),
    { name: "p", include: ["./*.test.ts"] });
  assert.deepEqual(planned.list(), [["p-environment-1", "/r/a.test.ts"]]);
});

test("a setup file that the include matches is not a test file, and an in-source test file is one", async () => {
  const planned = createPlannedFiles({ include: [] });
  await bundle(planned.plugin, "q", { a: "/r/test/a.ts", setup: "/r/test/setup.ts", once: "/r/test/once.ts", inside: "/r/src/inside.ts" },
    { name: "q", include: ["test/**/*.ts"], includeSource: ["src/**/*.ts"], setupFiles: ["./test/setup.ts"], globalSetup: "test/once.ts" });
  assert.deepEqual(planned.list(), [["q", "/r/test/a.ts"], ["q", "/r/src/inside.ts"]]);
});

test("where rstest tells a plugin no include, the config's own is used, and a new bundler drops the last one's files", async () => {
  const planned = createPlannedFiles({ include: ["*.test.ts"] });
  await bundle(planned.plugin, "gone", { a: "/r/a.test.ts" });
  await bundle(planned.plugin, "rstest-default", { a: "/r/a.test.ts", setup: "/r/setup.ts" });
  assert.deepEqual(planned.list(), [["rstest-default", "/r/a.test.ts"]]);
});

const exited = (signal: string) => ({ message: `Worker exited unexpectedly (code=null, signal=${signal})\n\nMaybe relevant test case` });
const cut = (message: { message: string }, project = "rstest") => ({ status: "fail", project, testPath: "/r/c.test.ts", errors: [message] });
const NAMED = "VERDICT fail: 1 of 1 file has no result: c.test.ts, ended by SIGTERM\n";

test("a worker's ending signal on its file or on a test leaves the file named and the run red (HEY-620)", () => {
  const beforeStart = { message: "Worker exited before start ack (code=null, signal=SIGTERM)" };
  for (const error of [exited("SIGTERM"), beforeStart]) {
    const onFile = report({ results: [cut(error)], testResults: [] });
    assert.deepEqual(onFile, { written: NAMED, exitCode: 1 });
    const onTest = report({ results: [{ ...cut(error), errors: [] }], testResults: [cut(error)] });
    assert.deepEqual(onTest, { written: NAMED, exitCode: 1 });
  }
  assert.match(report({ results: [cut(exited("SIGINT"))], testResults: [] }).written, /, ended by SIGINT\n$/);
});

test("a real failure in a cut-off file is still counted", () => {
  const real = { status: "fail", testPath: "/r/c.test.ts", errors: [{ message: "expected 1" }] };
  assert.equal(report({ results: [cut(exited("SIGTERM"))], testResults: [real, cut(exited("SIGTERM"))] }).written,
    "VERDICT fail: 1 of 1 file has no result: c.test.ts, 1 of 1 test failed, ended by SIGTERM\n");
});

test("a SIGKILL death, an exit with a code and an assertion that only quotes the words stay failures", () => {
  const messages = [exited("SIGKILL").message, "Worker exited unexpectedly (code=1, signal=null)",
    `expected "${exited("SIGTERM").message}"`];
  for (const message of messages) {
    assert.equal(report({ results: [cut({ message })], testResults: [cut({ message })] }).written,
      "VERDICT fail: 1 of 1 test failed in 1 file\n", message);
  }
});

test("the planned files are not read when only a worker was signalled", () => {
  const run = { results: [cut(exited("SIGTERM"))], testResults: [] };
  assert.equal(report(run, { expected: [["rstest", "/r/x.test.ts"]] }).written, NAMED);
});

test("of two projects that run one path, only the one whose worker was signalled is named", () => {
  const run = { results: [ran("a", "/r/c.test.ts"), cut(exited("SIGTERM"), "b")], testResults: pass(1) };
  const written: string[] = [];
  const reporter = createVerdictReporter({ write: (text) => written.push(text), root: "/r", proc: {} });
  reporter.onTestFileStart({ project: "a", testPath: "/r/c.test.ts" });
  reporter.onTestRunEnd(run);
  assert.equal(written.join(""), "VERDICT fail: 1 of 2 files has no result: c.test.ts (b), ended by SIGTERM\n");
});

test("beside a cut-off file, a file that would not load and an unhandled error are still told", () => {
  const broken = { status: "fail", testPath: "/r/b.test.ts", errors: [{ message: "SyntaxError" }] };
  assert.equal(report({ results: [broken, cut(exited("SIGTERM"))], testResults: [], unhandledErrors: [new Error("x")] }).written,
    "VERDICT fail: 1 of 2 files has no result: c.test.ts, 1 file failed, 1 unhandled error, ended by SIGTERM\n");
});
