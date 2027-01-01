/** The rules of the document: status precedence, exit codes, the reader, redaction, ranges and the published examples (HEY-683). */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { Ajv2020 } from "ajv/dist/2020.js";
import { combineStatus, exitCodeFor, isVerifiedPass, KINDS, readVerificationDocument, STATUSES, type StageOutcome } from "../verification.ts";
import { PROBLEM_CODES } from "./document.ts";
import { redact } from "./redact.ts";
import { satisfies } from "./versions.ts";

const SCHEMAS = new URL("../../schemas/", import.meta.url);
const read = (path: string): string => readFileSync(new URL(path, SCHEMAS), "utf8");
const schema = JSON.parse(read("verification.v1.json")) as {
  properties: { kind: { enum: string[] }; problems: { items: { properties: { code: { enum: string[] } } } } };
  $defs: { status: { enum: string[] } };
};
const validate = new Ajv2020({ strict: false }).compile(schema);
const example = (kind: string): string => read(`examples/${kind}.json`);

test("there is one example of each kind, and the schema and the reader accept it", () => {
  assert.deepEqual(readdirSync(new URL("examples/", SCHEMAS)).sort(), KINDS.map((kind) => `${kind}.json`).sort());
  for (const kind of KINDS) {
    const document = readVerificationDocument(example(kind));
    assert.equal(document.kind, kind);
    assert.ok(validate(document), `${kind}: ${JSON.stringify(validate.errors)}`);
  }
});

test("the schema and the types name the same statuses, kinds and codes", () => {
  assert.deepEqual(schema.$defs.status.enum, [...STATUSES]);
  assert.deepEqual(schema.properties.kind.enum, [...KINDS]);
  assert.deepEqual(schema.properties.problems.items.properties.code.enum, [...PROBLEM_CODES]);
});

test("the schema refuses a skip with no reason, a passed result with no files, and an unknown status", () => {
  const result = JSON.parse(example("result")) as Record<string, unknown>;
  assert.equal(validate({ ...result, status: "skipped", reason: undefined }), false);
  assert.equal(validate({ ...result, files: undefined }), false);
  assert.equal(validate({ ...result, status: "green" }), false);
  assert.equal(validate({ ...result, addedLater: true }), true);
});

test("the worst stage decides the whole", () => {
  for (const [at, worse] of STATUSES.entries()) {
    for (const better of STATUSES.slice(at)) {
      assert.equal(combineStatus([{ status: better, reason: "r" }, { status: worse, reason: "r" }]), worse, `${worse} over ${better}`);
    }
  }
});

test("a missing result is never green: no stage, a stage with no status, a skip with no reason", () => {
  const cases: StageOutcome[][] = [[], [{}], [{ status: "pass" }, {}], [{ status: "skipped" }], [{ status: "pass" }, { status: "skipped" }]];
  for (const stages of cases) assert.equal(combineStatus(stages), "incomplete", JSON.stringify(stages));
  assert.equal(combineStatus([{ status: "skipped", reason: "nothing changed" }]), "skipped");
});

test("each status has its exit code, and a signal's is 128 plus its number", () => {
  assert.deepEqual(STATUSES.map((status) => [status, exitCodeFor(status)]),
    [["failed", 1], ["infrastructure-error", 2], ["cancelled", 1], ["incomplete", 1], ["refused", 1], ["pass", 0], ["skipped", 0]]);
  assert.equal(exitCodeFor("failed", "SIGTERM"), 143);
  assert.equal(exitCodeFor("cancelled", "SIGINT"), 130);
});

test("only a result says that verification passed", () => {
  const result = readVerificationDocument(example("result"));
  assert.equal(isVerifiedPass(result), true);
  assert.equal(isVerifiedPass({ ...result, kind: "plan" }), false);
  assert.equal(isVerifiedPass({ ...result, files: undefined }), false);
  assert.equal(isVerifiedPass({ ...result, tests: undefined }), false);
  assert.equal(isVerifiedPass({ ...result, status: "incomplete" }), false);
  assert.equal(isVerifiedPass({ ...result, status: "skipped" }), false);
  assert.equal(isVerifiedPass({ ...result, status: "skipped", reason: "nothing changed" }), true);
  assert.equal(isVerifiedPass({ ...result, files: { ...result.files!, missing: [{ path: "src/a.test.ts" }] } }), false);
});

test("the reader throws on what is not one document of version 1, and keeps a field it does not know", () => {
  const document = JSON.parse(example("doctor")) as Record<string, unknown>;
  const text = (change: object): string => JSON.stringify({ ...document, ...change });
  for (const change of [{ schemaVersion: 2 }, { kind: "report" }, { status: "ok" }, { problems: undefined }, { toolchain: null }, { repository: [] }, { configuration: {} }]) {
    assert.throws(() => readVerificationDocument(text(change)), /not a verification document/, JSON.stringify(change));
  }
  assert.throws(() => readVerificationDocument(example("doctor") + example("doctor")));
  assert.throws(() => readVerificationDocument("[]"), /not a JSON object/);
  assert.equal((readVerificationDocument(text({ addedLater: 1 })) as unknown as { addedLater: number }).addedLater, 1);
});

test("redaction replaces the values of secret-named variables and the credentials of a URL, and nothing else", () => {
  const env = { GITHUB_TOKEN: "ghp_abcdef123", DB_PASSWORD: "ghp_abcdef123456", API_KEY: "k-123456", HOME: "/home/someone", KEYBOARD: "querty-layout", SHORT_TOKEN: "1" };
  assert.deepEqual(redact({ list: ["ghp_abcdef123456 ghp_abcdef123 k-123456 /home/someone querty-layout 1", "git+https://user:pw@example.org/x.git"] }, env),
    { list: ["<DB_PASSWORD> <GITHUB_TOKEN> <API_KEY> /home/someone querty-layout 1", "git+https://<redacted>@example.org/x.git"] });
});

test("the version ranges: a caret keeps the first number that is not 0, and >= has no upper bound", () => {
  const cases: [string, string, boolean][] = [
    ["0.12.3", "^0.12.3", true], ["0.12.6", "^0.12.3", true], ["0.12.2", "^0.12.3", false], ["0.13.0", "^0.12.3", false], ["1.0.2", "^0.12.3", false],
    ["6.4.0", "^6.0.3 || ^7.0.0", true], ["8.0.0", "^6.0.3 || ^7.0.0", false], ["0.0.3", "^0.0.3", true], ["0.0.4", "^0.0.3", false],
    ["22.15.0", ">=22.15.0", true], ["24.0.0", ">=22.15.0", true], ["22.14.9", ">=22.15.0", false], ["0.12.4-beta.1", "^0.12.3", false],
  ];
  for (const [version, range, expected] of cases) assert.equal(satisfies(version, range), expected, `${version} in ${range}`);
  assert.throws(() => satisfies("1.0.0", "~1.0.0"), /cannot read/);
});
