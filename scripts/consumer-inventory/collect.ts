/** The repositories to read: supplied checkouts with no network, or an organisation listed with `gh` and cloned (HEY-681). */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync } from "node:fs";
import { basename, join } from "node:path";
import type { RepositorySource, RepositoryState } from "./types.ts";
import { isLockfile, sortedBy } from "./text.ts";
import { type Blob, git, gitOr, listBlobs, readBlobs } from "./git.ts";

const SIZE_LIMIT = 2 * 1024 * 1024;
const LOCKFILE_LIMIT = 64 * 1024 * 1024;
const BINARY = /\.(png|jpe?g|gif|webp|ico|pdf|zip|gz|tgz|bz2|xz|7z|woff2?|ttf|otf|eot|mp[34]|wav|webm|mov|exe|dll|so|dylib|node|wasm|bin|nvda-addon|onnx|pt|parquet|sqlite)$/i;

const limitOf = (path: string): number => (isLockfile(path) ? LOCKFILE_LIMIT : SIZE_LIMIT);
const wanted = (path: string): boolean => !BINARY.test(path) && !/(^|\/)node_modules\//.test(path);
const tooLarge = (path: string) => ({ file: path, reason: `larger than ${limitOf(path)} bytes` });

type Contents = Pick<RepositorySource, "files" | "notRead">;

function asText(contents: Map<string, Buffer>): Map<string, string> {
  return new Map([...contents].filter(([, data]) => !data.includes(0)).map(([path, data]) => [path, data.toString("utf8")]));
}

function commitContents(directory: string, commit: string): Contents {
  const blobs = listBlobs(directory, commit).filter((blob) => wanted(blob.path));
  const fits = (blob: Blob): boolean => blob.size <= limitOf(blob.path);
  return {
    files: asText(readBlobs(directory, blobs.filter(fits))),
    notRead: sortedBy(blobs.filter((blob) => !fits(blob)).map((blob) => tooLarge(blob.path)), (entry) => entry.file),
  };
}

/** The regular files under a folder. A symbolic link is neither followed nor read: it can point anywhere. */
function regularFiles(root: string, under = ""): string[] {
  return readdirSync(join(root, under), { withFileTypes: true }).flatMap((entry) => {
    const path = under ? `${under}/${entry.name}` : entry.name;
    if (entry.isDirectory()) return entry.name === ".git" || entry.name === "node_modules" ? [] : regularFiles(root, path);
    return entry.isFile() && wanted(path) ? [path] : [];
  });
}

function folderContents(directory: string): Contents {
  const paths = regularFiles(directory);
  const fits = (path: string): boolean => statSync(join(directory, path)).size <= limitOf(path);
  return {
    files: asText(new Map(paths.filter(fits).map((path) => [path, readFileSync(join(directory, path))]))),
    notRead: sortedBy(paths.filter((path) => !fits(path)).map(tooLarge), (entry) => entry.file),
  };
}

const unread = (name: string, state: RepositoryState, reason: string, defaultBranch: string | null = null): RepositorySource =>
  ({ name, state, reason, defaultBranch, commit: null, files: new Map(), notRead: [] });

const readAt = (directory: string) => (ref: string, path: string): string | null =>
  (/^[0-9A-Za-z][0-9A-Za-z._/-]*$/.test(ref) ? gitOr(directory, ["cat-file", "blob", `${ref}:${path}`], null) : null);

/** One checkout at its HEAD commit, so uncommitted work is not read. A folder that is no checkout is read as it stands. */
function checkout(directory: string, name: string, defaultBranch: string | null): RepositorySource {
  const source = { name, state: "read" as const, reason: null, defaultBranch };
  if (!existsSync(join(directory, ".git"))) return { ...source, commit: null, ...folderContents(directory) };
  const commit = gitOr(directory, ["rev-parse", "--verify", "-q", "HEAD^{commit}"], null);
  if (!commit) return unread(name, "empty", "the checkout has no commit", defaultBranch);
  const head = gitOr(directory, ["rev-parse", "--abbrev-ref", "origin/HEAD"], null)?.replace(/^origin\//, "");
  return { ...source, defaultBranch: defaultBranch ?? head ?? null, commit, ...commitContents(directory, commit), readAt: readAt(directory) };
}

/** `owner/name` from the checkout's origin, or else its folder's name. */
function nameOf(directory: string): string {
  const url = existsSync(join(directory, ".git")) ? gitOr(directory, ["config", "--get", "remote.origin.url"], null) : null;
  return /[/:]([^/:]+\/[^/]+?)(\.git)?\/?$/.exec(url ?? "")?.[1] ?? basename(directory);
}

export type Expected = { name: string; state: RepositoryState; reason?: string | null; defaultBranch?: string | null };

/** What a repository the live scan listed is when no checkout of it was supplied: never "has no toolchain". */
function notSupplied({ name, state, reason, defaultBranch }: Expected): RepositorySource {
  if (state === "read") return unread(name, "absent", "not supplied to the offline scan", defaultBranch ?? null);
  return unread(name, state, reason ?? `${state} when the expected list was written`, defaultBranch ?? null);
}

/** A repository the list leaves out, such as a private one, stays out although its checkout was supplied. */
function asListed(source: RepositorySource, listed: Expected | undefined): RepositorySource {
  if (listed?.state !== "out-of-scope") return source;
  return { ...source, state: "out-of-scope", reason: listed.reason ?? "out of scope in the expected list", files: new Map(), notRead: [] };
}

export function collectCheckouts(parent: string, expected: Expected[]): RepositorySource[] {
  const byName = new Map(expected.map((entry) => [entry.name, entry]));
  const supplied = readdirSync(parent, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => join(parent, entry.name));
  const found = sortedBy(supplied, (path) => path).map((directory) => {
    const name = nameOf(directory);
    const listed = byName.get(name);
    return asListed(checkout(directory, name, listed?.defaultBranch ?? null), listed);
  });
  const names = new Set(found.map((source) => source.name));
  const twice = found.find((source, index) => found.findIndex((other) => other.name === source.name) !== index);
  if (twice) throw new Error(`two checkouts under ${parent} are of ${twice.name}: supply one`);
  return [...found, ...expected.filter((entry) => !names.has(entry.name)).map(notSupplied)];
}

type Listed = { nameWithOwner: string; isArchived: boolean; isEmpty: boolean; isPrivate: boolean; defaultBranchRef: { name: string } | null };

const FIELDS = "nameWithOwner,isArchived,isEmpty,isPrivate,defaultBranchRef";

const gh = (args: string[]): unknown => JSON.parse(execFileSync("gh", args, { encoding: "utf8", maxBuffer: 1 << 26, stdio: ["ignore", "pipe", "pipe"] }));

/** Why a listed repository is not cloned, or `null` when it is. */
function unreadable(repository: Listed, includePrivate: boolean): [RepositoryState, string] | null {
  if (repository.isArchived) return ["archived", repository.isEmpty ? "archived, and empty" : "archived"];
  if (repository.isEmpty) return ["empty", "no commit"];
  if (repository.isPrivate && !includePrivate) return ["out-of-scope", "private: read only with --include-private, and keep that result out of public places"];
  return null;
}

const firstLine = (error: unknown): string => ((error as { stderr?: string }).stderr || (error as Error).message).trim().split("\n").pop() as string;

function clone(repository: Listed, into: string, includePrivate: boolean): RepositorySource {
  const name = repository.nameWithOwner;
  const branch = repository.defaultBranchRef?.name || null;
  const skip = unreadable(repository, includePrivate);
  if (skip) return unread(name, skip[0], skip[1], branch);
  const directory = join(into, name.replace("/", "__"));
  try {
    mkdirSync(directory, { recursive: true });
    git(into, ["clone", "--quiet", "--depth", "1", "--no-checkout", "--no-tags", `https://github.com/${name}.git`, directory]);
  } catch (error) {
    return unread(name, "inaccessible", firstLine(error), branch);
  }
  return checkout(directory, name, branch);
}

function listed(organisations: string[], also: string[]): { repositories: Listed[]; failed: RepositorySource[] } {
  const repositories = organisations.flatMap((owner) => gh(["repo", "list", owner, "--limit", "1000", "--json", FIELDS]) as Listed[]);
  const failed: RepositorySource[] = [];
  for (const name of also) {
    try {
      repositories.push(gh(["repo", "view", name, "--json", FIELDS]) as Listed);
    } catch (error) {
      failed.push(unread(name, "inaccessible", firstLine(error)));
    }
  }
  return { repositories, failed };
}

export type LiveScan = { organisations: string[]; also: string[]; into: string; includePrivate: boolean };

export function collectLive({ organisations, also, into, includePrivate }: LiveScan): RepositorySource[] {
  const { repositories, failed } = listed(organisations, also);
  const unique = new Map(repositories.map((repository) => [repository.nameWithOwner, repository]));
  return [...[...unique.values()].map((repository) => clone(repository, into, includePrivate)), ...failed];
}
