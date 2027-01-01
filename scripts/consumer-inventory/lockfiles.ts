/** What a lockfile says about the toolchain: each importer's copy, and every copy somebody else asks for (HEY-681). */
import { parseAllDocuments } from "yaml";
import type { IndirectVersion, Resolution } from "./types.ts";
import { TOOLCHAIN_PACKAGE, directoryOf, sorted } from "./text.ts";

export type LockReading = {
  /** Resolutions by importer directory (relative to the lockfile, `.` for its own) and package name. */
  importers: Map<string, Map<string, Resolution>>;
  importerNames: Set<string>;
  indirect: IndirectVersion[];
};

type Dependencies = Record<string, { version?: string } | string>;
type PnpmLock = { importers?: Record<string, Record<string, Dependencies>>; snapshots?: Record<string, Record<string, Record<string, string>>> };

const SECTIONS = ["dependencies", "devDependencies", "optionalDependencies"];

const versionOnly = (locked: string): string => locked.split("(")[0];
const peersOf = (locked: string): string | null => (locked.includes("(") ? locked.slice(locked.indexOf("(")) : null);

function readPnpmImporters(lockfile: string, document: PnpmLock, reading: LockReading): void {
  for (const [importer, sections] of Object.entries(document.importers ?? {})) {
    reading.importerNames.add(importer);
    const found = reading.importers.get(importer) ?? new Map<string, Resolution>();
    const entries = SECTIONS.flatMap((section) => Object.entries(sections?.[section] ?? {}));
    for (const [name, entry] of entries.filter(([name]) => TOOLCHAIN_PACKAGE.test(name))) {
      const locked = String(typeof entry === "string" ? entry : entry.version);
      found.set(name, { lockfile, importer, version: versionOnly(locked), peers: peersOf(locked) });
    }
    reading.importers.set(importer, found);
  }
}

function readPnpmSnapshots(lockfile: string, document: PnpmLock, reading: LockReading): void {
  for (const [via, snapshot] of Object.entries(document.snapshots ?? {})) {
    const asked = Object.entries({ ...snapshot?.dependencies, ...snapshot?.optionalDependencies });
    for (const [name, locked] of asked.filter(([name]) => TOOLCHAIN_PACKAGE.test(name))) {
      reading.indirect.push({ lockfile, package: name, version: versionOnly(locked), via: versionOnly(via) });
    }
  }
}

/** pnpm writes more than one YAML document when it records its own package manager, so all of them are read. */
export function readPnpmLock(lockfile: string, text: string): LockReading {
  const reading: LockReading = { importers: new Map(), importerNames: new Set(), indirect: [] };
  for (const parsed of parseAllDocuments(text)) {
    if (parsed.errors.length > 0) throw new Error(parsed.errors[0].message);
    const document = (parsed.toJS({ maxAliasCount: -1 }) ?? {}) as PnpmLock;
    readPnpmImporters(lockfile, document, reading);
    readPnpmSnapshots(lockfile, document, reading);
  }
  return reading;
}

type NpmEntry = { version?: string; link?: boolean; peerDependencies?: Record<string, string> } & Record<string, unknown>;
type NpmPackages = Record<string, NpmEntry>;

const asked = (entry: NpmEntry): string[] => SECTIONS.concat("peerDependencies").flatMap((section) => Object.keys((entry[section] as object) ?? {}));

/** Where Node would find `name` from the package at `from`: its own `node_modules`, then each parent's. */
function installedAt(packages: NpmPackages, from: string, name: string): string | null {
  for (let base = from; ; base = directoryOf(base)) {
    const candidate = `${base ? `${base}/` : ""}node_modules/${name}`;
    if (packages[candidate]) return candidate;
    if (!base) return null;
  }
}

function npmPeers(packages: NpmPackages, at: string): string | null {
  const peers = sorted(Object.keys(packages[at].peerDependencies ?? {})).flatMap((peer) => {
    const found = installedAt(packages, at, peer);
    return found ? [`(${peer}@${packages[found].version})`] : [];
  });
  return peers.length > 0 ? peers.join("") : null;
}

function readNpmImporter(lockfile: string, packages: NpmPackages, importer: string, reading: LockReading): void {
  const directory = importer === "." ? "" : importer;
  const found = new Map<string, Resolution>();
  for (const name of asked(packages[directory]).filter((name) => TOOLCHAIN_PACKAGE.test(name))) {
    const at = installedAt(packages, directory, name);
    if (at) found.set(name, { lockfile, importer, version: String(packages[at].version), peers: npmPeers(packages, at) });
  }
  reading.importerNames.add(importer);
  reading.importers.set(importer, found);
}

export function readNpmLock(lockfile: string, text: string): LockReading {
  const packages = ((JSON.parse(text) as { packages?: NpmPackages }).packages ?? {}) as NpmPackages;
  const reading: LockReading = { importers: new Map(), importerNames: new Set(), indirect: [] };
  for (const [path, entry] of Object.entries(packages)) {
    if (!path.includes("node_modules/")) {
      if (!entry.link) readNpmImporter(lockfile, packages, path || ".", reading);
      continue;
    }
    const via = `${path.slice(path.lastIndexOf("node_modules/") + "node_modules/".length)}@${entry.version}`;
    for (const name of asked(entry).filter((name) => TOOLCHAIN_PACKAGE.test(name))) {
      const at = installedAt(packages, path, name);
      if (at) reading.indirect.push({ lockfile, package: name, version: String(packages[at].version), via });
    }
  }
  return reading;
}
