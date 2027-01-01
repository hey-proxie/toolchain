import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { quickStartActions, quickStartBlocks, repositoryOf, workflowInputProblems } from "./quickstart.ts";

const README = `# x
## Quick start (five minutes)

\`\`\`sh
pnpm add -D @hey-proxie/toolchain typescript
# a comment
pnpm exec rstest run
\`\`\`

\`\`\`ts
// src/a.test.ts
import x from "@hey-proxie/toolchain/rstest-config";
\`\`\`

\`\`\`yaml
name: release
\`\`\`

## Next

\`\`\`sh
rm -rf nothing
\`\`\`
`;

test("the quick start's blocks become commands, files and workflows, and only the installed package's name is replaced", () => {
  assert.deepEqual(quickStartActions(quickStartBlocks(README), "/tmp/c.tgz"), [
    { run: "pnpm add -D /tmp/c.tgz typescript" },
    { run: "pnpm exec rstest run" },
    { write: "src/a.test.ts", text: '// src/a.test.ts\nimport x from "@hey-proxie/toolchain/rstest-config";\n' },
    { workflow: "name: release\n" },
  ]);
});

test("an install command that names the package not once is refused", () => {
  for (const install of ["pnpm add -D typescript", "pnpm add -D @hey-proxie/toolchain @hey-proxie/toolchain", "npm i @hey-proxie/toolchain"]) {
    assert.throws(() => quickStartActions([{ lang: "sh", code: `${install}\n` }], "/tmp/c.tgz"), /exactly once/, install);
  }
});

test("a block that names no file, and a README with no quick start or no block, are refused", () => {
  assert.throws(() => quickStartActions([{ lang: "json", code: "{}\n" }], "t"), /does not name its file/);
  assert.throws(() => quickStartBlocks("# x\n"), /no `## Quick start` section/);
  assert.throws(() => quickStartBlocks("## Quick start\n\ntext\n"), /no code block/);
  // The section ends at the next heading, also when that heading is the next line.
  assert.throws(() => quickStartBlocks("## Quick start\n## Next\n\n```sh\nls\n```\n"), /no code block/);
});

test("this README's quick start installs the package once and ends in a test run", () => {
  const readme = readFileSync(new URL("../../README.md", import.meta.url), "utf8");
  const manifest = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")) as { peerDependencies: Record<string, string> };
  const commands = quickStartActions(quickStartBlocks(readme), "t").flatMap((action) => ("run" in action ? [action.run] : []));
  assert.ok(commands.includes("pnpm exec rstest run"), commands.join("; "));
  assert.ok(commands[0].includes(`@rstest/core@${manifest.peerDependencies["@rstest/core"]} `), "the documented range is not the peer range");
  // A new major is not picked up by itself: the documented one is a major the peer range allows.
  const compiler = / typescript@\^(\d+) /.exec(commands[0])?.[1];
  assert.ok(compiler !== undefined && manifest.peerDependencies.typescript.includes(`^${compiler}.`), commands[0]);
});

const CALLED = `on:
  workflow_call:
    inputs:
      kind: { required: true, type: string }
      node-version: { type: string }
`;
const read = (file: string): string | undefined => (file === "release.yml" ? CALLED : undefined);
const caller = (file: string, passed: string): string => `jobs:
  release:
    uses: owner/name/.github/workflows/${file}@<sha>
    with: { ${passed} }
  other:
    runs-on: ubuntu-latest
`;

test("the inputs a documented call passes are checked against the called workflow", () => {
  const problems = (file: string, passed: string) => workflowInputProblems(caller(file, passed), { repository: "owner/name", read });
  assert.deepEqual(problems("release.yml", "kind: npm"), { calls: 1, problems: [] });
  assert.deepEqual(problems("release.yml", "kinds: npm").problems, ["release.yml has no input kinds", "release.yml requires the input kind"]);
  assert.deepEqual(problems("gone.yml", "kind: npm").problems, ["gone.yml is not a workflow of owner/name"]);
  assert.deepEqual(workflowInputProblems("jobs:\n  a:\n    uses: owner/nmae/.github/workflows/release.yml@v1\n", { repository: "owner/name", read }).problems,
    ["owner/nmae/.github/workflows/release.yml@v1 is not a workflow of owner/name"]);
  assert.deepEqual(workflowInputProblems(caller("push.yml", ""), { repository: "owner/name", read: () => "on: { push: {} }\n" }).problems,
    ["push.yml cannot be called: it has no workflow_call trigger"]);
  assert.deepEqual(workflowInputProblems("issuer: x\n", { repository: "owner/name", read }), { calls: 0, problems: [] });
});

test("the repository is read from the manifest's git address", () => {
  assert.equal(repositoryOf("git+https://github.com/owner/name.git"), "owner/name");
});
