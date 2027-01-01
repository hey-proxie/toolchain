import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// NO FILE OF THIS PACKAGE ASSUMES AN ORGANISATION (HEY-190). The package is a toolkit for any repository, so the name of the organisation it came from
// is a failure wherever it appears, except in the records of that history. `offences` is the judgment, run over a tree this file writes; the last test
// runs it over the tracked files of this repository, so a new assumption fails here and names its `file:line`.

const ROOT = fileURLToPath(new URL("../", import.meta.url));

/** Files that are a record of the past, not an assumption of the present: the changelog, the migration guide, changesets, acceptance files, the parity snapshots of earlier workflow files, the reports on named consumer repositories (HEY-681), and this guard. */
const RECORDS = [
  /^CHANGELOG\.md$/,
  /^MIGRATION\.md$/,
  /^\.changeset\//,
  /^\.acceptance\//,
  /^scripts\/fixtures\/release-[^/]*before-[^/]*\.yml$/,
  /^scripts\/no-org-assumptions\.test\.ts$/,
  /^docs\/(consumers|verification)\//,
];

/** A citation of where a decision came from (`<org>/<repo>#<number>`, `A11-<number>`): a link to history, which assumes nothing. */
const PROVENANCE = /a11ign\/[A-Za-z0-9._-]+#\d+|A11-\d+/gi;

const ORGANISATION = /a11ign/i;

type Offence = { file: string; line: number; text: string };

/** Every line of a tree, outside the records, that names the organisation other than as a provenance citation. */
function offences(tree: Record<string, string>): Offence[] {
  return Object.entries(tree)
    .filter(([file]) => !RECORDS.some((record) => record.test(file)))
    .flatMap(([file, text]) =>
      text.split("\n").flatMap((line, index) => (ORGANISATION.test(line.replace(PROVENANCE, "")) ? [{ file, line: index + 1, text: line.trim() }] : [])));
}

const describeOffence = ({ file, line, text }: Offence): string => `${file}:${line}: ${text.slice(0, 120)}`;

test("a line that names the organisation is found, with its file and line", () => {
  const found = offences({ "src/a.ts": "const ok = 1;\nconst scope = '@A11IGN/x';" });
  assert.deepEqual(found.map(describeOffence), ["src/a.ts:2: const scope = '@A11IGN/x';"]);
});

test("a provenance citation is not an assumption, and a line with a citation AND a bare name still is", () => {
  assert.deepEqual(offences({ "src/a.ts": "// see a11ign/widget#12 and A11-253" }), []);
  assert.equal(offences({ "src/a.ts": "// see a11ign/widget#12, then ask a11ign" }).length, 1);
});

test("the records of the past are skipped, and nothing else is", () => {
  const files = ["CHANGELOG.md", "MIGRATION.md", ".changeset/a.md", ".acceptance/b.md", "scripts/fixtures/release-before-3713.yml",
    "scripts/fixtures/release-per-merge-before-3766.yml", "scripts/no-org-assumptions.test.ts", "docs/consumers/inventory.md", "docs/verification/a.md"];
  assert.deepEqual(offences(Object.fromEntries(files.map((file) => [file, "a11ign"]))), []);
  for (const file of ["README.md", "scripts/fixtures/release-after.yml", "src/MIGRATION.md", "docs/CHANGELOG.md", "docs/other.md", "src/docs/consumers/a.ts"]) {
    assert.equal(offences({ [file]: "a11ign" }).length, 1, `${file} is not a record`);
  }
});

function trackedAndNew(): string[] {
  const list = (args: string[]) => execFileSync("git", args, { cwd: ROOT, encoding: "utf8", maxBuffer: 1 << 26 }).split("\n").filter(Boolean);
  // Untracked files that are not ignored count too: this runs before a new file is committed.
  return [...new Set([...list(["ls-files"]), ...list(["ls-files", "--others", "--exclude-standard"])])];
}

test("no tracked file outside the records names the organisation", () => {
  const files = trackedAndNew();
  assert.ok(files.length > 100, `only ${files.length} files listed: the tree was not read, so the check below would pass on nothing`);
  const tree: Record<string, string> = {};
  for (const file of files) {
    let text: string;
    try {
      text = readFileSync(new URL(file, `file://${ROOT}`), "utf8");
    } catch {
      continue; // listed but deleted in the working tree
    }
    if (!text.includes("\0")) tree[file] = text;
  }
  assert.deepEqual(offences(tree).map(describeOffence), []);
});
