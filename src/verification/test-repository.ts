/** A fixture repository is one JSON file, path to text, written to a temporary folder (HEY-683). For tests only. */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after } from "node:test";

/** Removed when the file that imported this has run its tests. */
const written: string[] = [];
after(() => written.forEach((root) => rmSync(root, { recursive: true, force: true })));

export function fixture(name: string): Record<string, string> {
  return JSON.parse(readFileSync(new URL(`./repositories.fixtures/${name}.json`, import.meta.url), "utf8")) as Record<string, string>;
}

export function writeRepository(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), "toolchain-repository-"));
  written.push(root);
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
}
