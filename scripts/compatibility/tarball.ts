/**
 * THE CANDIDATE TARBALL (HEY-682): packed from a copy of this tree that holds no `dist`, so only `prepack` can have built what is in it, and the
 * working tree's own `dist` is neither read nor touched. Its files are kept unpacked beside it, to prove later that they are what got installed.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, symlinkSync } from "node:fs";
import { dirname, join } from "node:path";
import { sandboxGitEnv } from "../../src/lib/git-env.ts";
import { promisedPaths } from "../release-pack-contents.ts";
import type { Manifest } from "./consumer.ts";
import type { Sandbox } from "./sandbox.ts";

export type Tarball = { path: string; unpacked: string };

/** Every file under `dir`, as a path from it with `/`; a `node_modules` is not the package's own. */
export function listFiles(dir: string, from = ""): string[] {
  return readdirSync(join(dir, from), { withFileTypes: true }).flatMap((entry) => {
    const path = from === "" ? entry.name : `${from}/${entry.name}`;
    if (!entry.isDirectory()) return [path];
    return entry.name === "node_modules" ? [] : listFiles(dir, path);
  });
}

const sha256 = (path: string): string => createHash("sha256").update(readFileSync(path)).digest("hex");

/** Every path the manifest promises is there, and no source or source map. */
export function checkFiles(files: string[], manifest: Manifest): string {
  const present = new Set(files);
  const missing = promisedPaths(manifest).filter((path) => !present.has(path));
  assert.deepEqual(missing, [], `the tarball is missing ${missing.join(", ")}`);
  const unwanted = files.filter((file) => file.startsWith("src/") || file.endsWith(".map"));
  assert.deepEqual(unwanted, [], `the tarball ships ${unwanted.join(", ")}`);
  assert.ok(files.some((file) => file.startsWith("dist/") && file.endsWith(".mjs")), "positive control: the tarball lists its built .mjs files");
  return `files: the ${promisedPaths(manifest).length} paths the manifest promises are among ${files.length} packed, with no src/ and no source map`;
}

/** One line for each file of `tarball` that `installed` lacks or holds with other bytes, and for each file it adds. */
export function differences(tarball: string, installed: string): string[] {
  const expected = new Set(listFiles(tarball));
  const actual = new Set(listFiles(installed));
  return [
    ...[...expected].filter((path) => !actual.has(path)).map((path) => `${path} is not installed`),
    ...[...actual].filter((path) => !expected.has(path)).map((path) => `${path} is installed and not in the tarball`),
    ...[...expected].filter((path) => actual.has(path) && sha256(join(tarball, path)) !== sha256(join(installed, path))).map((path) => `${path} has other bytes than in the tarball`),
  ];
}

/** The tracked and the new files, never the ignored ones: a `dist` left from an earlier build is not copied. */
function copySource(packageDir: string, into: string): void {
  for (const path of sourceFiles(packageDir)) {
    if (!existsSync(join(packageDir, path))) continue;
    mkdirSync(dirname(join(into, path)), { recursive: true });
    cpSync(join(packageDir, path), join(into, path), { verbatimSymlinks: true });
  }
  assert.ok(!existsSync(join(into, "dist")), "the copy that is packed already holds a dist");
  // The build's own tools; nothing of it is packed.
  symlinkSync(join(packageDir, "node_modules"), join(into, "node_modules"));
}

function sourceFiles(packageDir: string): string[] {
  return execFileSync("git", ["-C", packageDir, "ls-files", "-z", "--cached", "--others", "--exclude-standard"], { env: sandboxGitEnv(), encoding: "utf8" })
    .split("\0").filter(Boolean);
}

function packDirectory(sandbox: Sandbox, source: string, into: string, flags: string[]): Tarball {
  sandbox.run("npm", ["pack", ...flags, "--pack-destination", into], { cwd: source });
  const [name] = readdirSync(into).filter((file) => file.endsWith(".tgz"));
  assert.ok(name !== undefined, `npm pack wrote no tarball in ${into}`);
  const path = join(into, name);
  sandbox.run("tar", ["-xzf", path, "-C", into], { cwd: into });
  return { path, unpacked: join(into, "package") };
}

/** The candidate: `npm pack` with its scripts, so `prepack` builds. */
export function packCandidate(sandbox: Sandbox, packageDir: string): Tarball {
  const source = sandbox.dir("source");
  copySource(packageDir, source);
  return packDirectory(sandbox, source, sandbox.dir("candidate"), []);
}

/** The candidate with one thing wrong, packed as it stands. */
export function packBroken(sandbox: Sandbox, candidate: Tarball, broken: { name: string; damage: (dir: string) => void }): Tarball {
  const source = sandbox.dir(`broken-source-${broken.name}`);
  cpSync(candidate.unpacked, source, { recursive: true });
  broken.damage(source);
  return packDirectory(sandbox, source, sandbox.dir(`broken-${broken.name}`), ["--ignore-scripts"]);
}
