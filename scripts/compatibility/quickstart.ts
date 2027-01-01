/**
 * THE QUICK START GATE (HEY-682): the README's own steps, run in an empty project. The documentation is what is tested, so the only text replaced
 * is the package name in the install command, by the candidate tarball's path. A `sh` block is run line by line; any other block names its file in
 * its first line (`// <path>`) and is written there. A `yaml` block is a workflow or a policy: it is parsed, and what it passes to a workflow of
 * this package is checked against that workflow.
 */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { parse } from "yaml";
import { PACKAGE_NAME, installedDir } from "./consumer.ts";
import type { Sandbox } from "./sandbox.ts";
import { differences, type Tarball } from "./tarball.ts";

export type Block = { lang: string; code: string };

/** The fenced blocks of the "Quick start" section, in order. */
export function quickStartBlocks(readme: string): Block[] {
  const start = readme.search(/^## Quick start/m);
  assert.ok(start >= 0, "the README has no `## Quick start` section");
  const rest = readme.slice(start).split("\n").slice(1).join("\n");
  const end = rest.search(/^## /m);
  const section = end < 0 ? rest : rest.slice(0, end);
  const blocks = [...section.matchAll(/^```(\w*)\n([\s\S]*?)^```$/gm)].map(([, lang, code]) => ({ lang, code }));
  assert.ok(blocks.length > 0, "the quick start has no code block");
  return blocks;
}

export type Action = { run: string } | { write: string; text: string } | { workflow: string };

function actionsOf({ lang, code }: Block): Action[] {
  if (lang === "sh") return code.split("\n").map((line) => line.trim()).filter((line) => line !== "" && !line.startsWith("#")).map((run) => ({ run }));
  if (lang === "yaml") return [{ workflow: code }];
  const path = /^\/\/ (\S+)\n/.exec(code)?.[1];
  assert.ok(path !== undefined, `a \`${lang}\` block of the quick start does not name its file in a first line \`// <path>\`: ${code.split("\n")[0]}`);
  return [{ write: path, text: code }];
}

/** The steps as actions, with the tarball in the place of the package name in the one command that installs it. */
export function quickStartActions(blocks: Block[], tarball: string): Action[] {
  let replaced = 0;
  const actions = blocks.flatMap(actionsOf).map((action) => {
    if (!("run" in action) || !/^pnpm add /.test(action.run)) return action;
    const words = action.run.split(" ").map((word) => (word === PACKAGE_NAME ? (replaced++, tarball) : word));
    return { run: words.join(" ") };
  });
  assert.equal(replaced, 1, `the install command must name ${PACKAGE_NAME} exactly once; it was replaced ${replaced} times`);
  return actions;
}

type Called = { jobs?: Record<string, { uses?: string; with?: Record<string, unknown> }> };
type Callable = { on: { workflow_call: { inputs?: Record<string, { required?: boolean }> } | null } };

/** What is wrong with one call of the workflow `file`, whose text is `text`, that passes the inputs `passed`. */
function callProblems(file: string, text: string, passed: string[]): string[] {
  const on = (parse(text) as Callable).on;
  if (!("workflow_call" in on)) return [`${file} cannot be called: it has no workflow_call trigger`];
  const inputs = on.workflow_call?.inputs ?? {};
  return [
    ...passed.filter((name) => !(name in inputs)).map((name) => `${file} has no input ${name}`),
    ...Object.entries(inputs).filter(([name, input]) => input.required === true && !passed.includes(name)).map(([name]) => `${file} requires the input ${name}`),
  ];
}

/**
 * What is wrong with the calls of reusable workflows in a documented file, and how many calls of `repository` (`<owner>/<name>`) were read. The
 * quick start documents no other repository's workflow, so a call of one is a mistyped name.
 */
export function workflowInputProblems(yaml: string, { repository, read }: { repository: string; read: (file: string) => string | undefined }): { calls: number; problems: string[] } {
  const prefix = `${repository}/.github/workflows/`;
  const used = Object.values((parse(yaml) as Called).jobs ?? {}).filter((job) => job.uses !== undefined);
  const calls = used.filter((job) => job.uses?.startsWith(prefix));
  const strangers = used.filter((job) => !job.uses?.startsWith(prefix)).map((job) => `${job.uses} is not a workflow of ${repository}`);
  const problems = calls.flatMap((job) => {
    const file = (job.uses as string).slice(prefix.length).split("@")[0];
    const text = read(file);
    return text === undefined ? [`${file} is not a workflow of ${repository}`] : callProblems(file, text, Object.keys(job.with ?? {}));
  });
  return { calls: calls.length, problems: [...strangers, ...problems] };
}

export const repositoryOf = (url: string): string => url.replace(/^.*github\.com\//, "").replace(/\.git$/, "");

/** How many calls of this package's workflows the documented files make; any input that is wrong throws. `root` is this package's folder. */
function checkWorkflows(yamls: string[], root: string): number {
  const manifest = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { repository: { url: string } };
  const read = (file: string): string | undefined => {
    const path = join(root, ".github/workflows", file);
    return existsSync(path) ? readFileSync(path, "utf8") : undefined;
  };
  const checked = yamls.map((yaml) => workflowInputProblems(yaml, { repository: repositoryOf(manifest.repository.url), read }));
  const problems = checked.flatMap((one) => one.problems);
  assert.deepEqual(problems, [], problems.join("; "));
  const calls = checked.reduce((sum, one) => sum + one.calls, 0);
  assert.ok(calls > 0, "no call of a workflow of this package was read, so no input was checked");
  return calls;
}

type QuickStart = { sandbox: Sandbox; tarball: Tarball; repository: string };

/** Returns the line that says what was run. The last test run must end in a passing VERDICT line. */
export function runQuickStart({ sandbox, tarball, repository }: QuickStart): string {
  const actions = quickStartActions(quickStartBlocks(readFileSync(join(repository, "README.md"), "utf8")), tarball.path);
  const project = sandbox.dir("quickstart");
  let output = "";
  for (const action of actions) {
    if ("write" in action) {
      mkdirSync(dirname(join(project, action.write)), { recursive: true });
      writeFileSync(join(project, action.write), action.text);
    } else if ("run" in action) {
      // `AI_AGENT` changes what a run prints, not what it does: it is what adds the VERDICT line.
      const ran = sandbox.attempt("sh", ["-c", action.run], { cwd: project, env: { AI_AGENT: "clean-consumer" } });
      assert.equal(ran.status, 0, `the documented command \`${action.run}\` exited ${ran.status}:\n${ran.output}`);
      output += ran.output;
    }
  }
  assert.match(output, /^VERDICT pass: 1 test in 1 file/m, `the quick start ran no passing test:\n${output}`);
  const found = differences(tarball.unpacked, installedDir(project));
  assert.deepEqual(found, [], `the quick start did not install the candidate: ${found.join("; ")}`);
  const calls = checkWorkflows(actions.flatMap((action) => ("workflow" in action ? [action.workflow] : [])), repository);
  const commands = actions.filter((action) => "run" in action).length;
  return `quick start: ${commands} documented commands ran to a passing test, and the inputs of ${calls} workflow calls exist`;
}
