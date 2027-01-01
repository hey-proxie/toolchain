/**
 * THE TWO CLEAN COPIES OF A CONSUMER (HEY-682), at its pinned commit: one installed as the consumer installs today, one with the candidate under
 * the name the consumer imports. A private repository cannot be fetched, since a child here has no token: the person running this supplies a
 * checkout of it. A candidate that does not install is the candidate's failure, and nothing is installed in its place.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { declares, readDependencies, rewriteManifest } from "./manifests.ts";
import type { Sandbox } from "./sandbox.ts";
import { differences, type Tarball } from "./tarball.ts";

export type Install = "pnpm" | "npm" | "npm-temporary";
export type Pinned = { name: string; commit: string };
export type Copy = {
  root: string;
  /** Where a temporary install goes, beside the copy, as a CI job's temporary folder is outside its checkout. */
  prefix: string;
  /** The tracked folders whose manifest declares the package. */
  manifests: string[];
};

const INSTALL_LIMIT_MS = 600_000;

/** The consumer's repository at the pinned commit, as a local repository the copies are cloned from. */
export function fetchSource(sandbox: Sandbox, { name, commit }: Pinned, { supplied, history }: { supplied: string | undefined; history: boolean }): string {
  const short = name.split("/")[1];
  if (supplied !== undefined && existsSync(join(supplied, short))) {
    const checkout = join(supplied, short);
    sandbox.run("git", ["-c", "safe.directory=*", "cat-file", "-e", `${commit}^{commit}`], { cwd: checkout });
    return checkout;
  }
  const source = sandbox.dir(`source-${short}`);
  const git = (...args: string[]): string => sandbox.run("git", args, { cwd: source, env: { GIT_TERMINAL_PROMPT: "0" } });
  git("init", "--quiet");
  git("fetch", "--quiet", ...(history ? [] : ["--depth", "1"]), `https://github.com/${name}.git`, commit);
  git("checkout", "--quiet", "-b", "pinned", "FETCH_HEAD");
  return source;
}

export function copyAt(sandbox: Sandbox, source: string, { name, commit, side, imports }: Pinned & { side: string; imports: string }): Copy {
  const into = sandbox.dir(`${side}-${name.split("/")[1]}`);
  const root = join(into, "repository");
  sandbox.run("git", ["-c", "safe.directory=*", "clone", "--quiet", "--no-hardlinks", source, root], { cwd: into });
  sandbox.run("git", ["checkout", "--quiet", "--detach", commit], { cwd: root });
  const tracked = sandbox.run("git", ["ls-files", "-z", "--", "package.json", "*/package.json"], { cwd: root }).split("\0").filter(Boolean);
  const manifests = tracked.map((path) => join(path, "..")).filter((folder) => declares(readDependencies(join(root, folder)), imports));
  assert.ok(manifests.length > 0, `no manifest of ${name} declares ${imports}`);
  return { root, prefix: join(into, "toolchain"), manifests };
}

type Installing = { install: Install; imports: string; tarball?: Tarball };

/** What a temporary install takes, as the consumer's CI step does: the package, and the compiler and coverage it declares. */
function temporarySpecs(copy: Copy, { imports, tarball }: Installing): string[] {
  const manifest = readDependencies(join(copy.root, copy.manifests[0]));
  const declared = { ...manifest.dependencies, ...manifest.devDependencies };
  const own = tarball === undefined ? declared[imports] : `file:${tarball.path}`;
  return [`${imports}@${own}`, ...["@rstest/coverage-v8", "typescript"].flatMap((name) => (declared[name] === undefined ? [] : [`${name}@${declared[name]}`]))];
}

function installCommand(copy: Copy, installing: Installing): string[] {
  const candidate = installing.tarball !== undefined;
  if (installing.install === "pnpm") return ["pnpm", "install", candidate ? "--no-frozen-lockfile" : "--frozen-lockfile", "--ignore-scripts"];
  if (installing.install === "npm") return ["npm", candidate ? "install" : "ci", "--ignore-scripts", "--no-audit", "--no-fund"];
  const flags = ["--no-save", "--no-package-lock", "--ignore-scripts", "--no-audit", "--no-fund", "--prefix", copy.prefix];
  return ["npm", "install", ...flags, ...temporarySpecs(copy, installing)];
}

export function installCopy(sandbox: Sandbox, copy: Copy, installing: Installing): string {
  const { imports, tarball, install } = installing;
  if (tarball !== undefined && install !== "npm-temporary") {
    for (const folder of copy.manifests) rewriteManifest(join(copy.root, folder), { [imports]: `file:${tarball.path}` });
  }
  if (install === "npm-temporary") writeFileSync(join(sandbox.root, "empty.json"), "{}");
  const [command, ...args] = installCommand(copy, installing);
  sandbox.run(command, args, { cwd: copy.root, timeout: INSTALL_LIMIT_MS });
  return [command, ...args].join(" ");
}

/** The installed folder of the package for each importer: a workspace manifest may have its own, or take the root's. */
export function installedCopies(copy: Copy, { install, imports }: Installing): { importer: string; dir: string }[] {
  if (install === "npm-temporary") return [{ importer: "temporary install", dir: join(copy.prefix, "node_modules", imports) }];
  return copy.manifests.map((folder) => {
    const own = join(copy.root, folder, "node_modules", imports);
    return { importer: folder, dir: existsSync(own) ? own : join(copy.root, "node_modules", imports) };
  });
}

export const versionAt = (dir: string): string => (JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as { version: string }).version;

/** Every importer has the candidate's files, byte for byte. */
export function assertCandidateLoaded(copy: Copy, installing: Installing & { tarball: Tarball }): string {
  const copies = installedCopies(copy, installing);
  for (const { importer, dir } of copies) {
    const other = differences(installing.tarball.unpacked, dir);
    assert.deepEqual(other, [], `${importer} does not have the candidate: ${other.slice(0, 5).join("; ")}`);
  }
  return `${copies.length} importer(s): ${copies.map(({ importer }) => importer).join(", ")}`;
}
