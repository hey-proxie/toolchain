import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parse } from "yaml";

// THE README DOCUMENTS EVERY INPUT (HEY-190). A reusable workflow's `workflow_call` inputs are its interface, and a consumer finds them in README.md:
// an input added to a workflow and not to the README fails here, naming the input. `documentedInputs` is the judgment, run over text this file
// writes; the last test runs it over the three workflows a repository calls.

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const WORKFLOWS = ["release-per-merge.yml", "changeset-required.yml", "auto-arm.yml"];

/** The names of the `workflow_call` inputs of a workflow file's text. */
export function callInputs(workflow: string): string[] {
  const inputs = (parse(workflow) as { on?: { workflow_call?: { inputs?: Record<string, unknown> } } }).on?.workflow_call?.inputs;
  return Object.keys(inputs ?? {});
}

/** The inputs a README does not name as a code span (`` `name` ``). */
export function undocumented(inputs: string[], readme: string): string[] {
  return inputs.filter((name) => !readme.includes(`\`${name}\``));
}

test("an input the README does not name is found, and one it names is not", () => {
  assert.deepEqual(undocumented(["kind", "new-input"], "| `kind` | yes |"), ["new-input"]);
  assert.deepEqual(undocumented(["kind"], "| `kind` | yes |"), []);
  assert.deepEqual(undocumented(["kind"], "kindly"), ["kind"], "a word that holds the name is not a code span of it");
});

test("the inputs are read from `workflow_call`, and only from it", () => {
  const text = "on:\n  workflow_dispatch: { inputs: { pr: { type: string } } }\n  workflow_call:\n    inputs:\n      kind: { type: string }\n";
  assert.deepEqual(callInputs(text), ["kind"]);
});

test("every `workflow_call` input of the three reusable workflows is in the README", () => {
  const readme = read("README.md");
  for (const file of WORKFLOWS) {
    const inputs = callInputs(read(`.github/workflows/${file}`));
    assert.ok(inputs.length > 0, `${file} declares no input: the check would pass on nothing`);
    assert.deepEqual(undocumented(inputs, readme), [], `${file} has inputs README.md does not document`);
  }
});
