/**
 * POINTING A COPY OF A REPOSITORY AT THE CANDIDATE (HEY-682): every manifest that declares the toolchain is rewritten to the packed tarball, under
 * the name that repository imports, so a fixture and a real consumer are moved the same way. A repository that has not changed its package name
 * gets the candidate under the old one: this tests behaviour, and leaves the rename to be tested by itself.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const SECTIONS = ["dependencies", "devDependencies", "optionalDependencies"] as const;

export type Dependencies = Partial<Record<(typeof SECTIONS)[number], Record<string, string>>>;

export const declares = (manifest: Dependencies, name: string): boolean => SECTIONS.some((section) => manifest[section]?.[name] !== undefined);

/** Every declared name that `specs` has is given that spec; nothing is added to a manifest that did not declare it. */
export function withSpecs<T extends Dependencies>(manifest: T, specs: Record<string, string>): T {
  const sections = SECTIONS.flatMap((section) => {
    const declared = manifest[section];
    if (declared === undefined) return [];
    return [[section, Object.fromEntries(Object.entries(declared).map(([name, spec]) => [name, specs[name] ?? spec]))]];
  });
  return { ...manifest, ...Object.fromEntries(sections) };
}

export const readDependencies = (dir: string): Dependencies => JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as Dependencies;

export function rewriteManifest(dir: string, specs: Record<string, string>): void {
  writeFileSync(join(dir, "package.json"), `${JSON.stringify(withSpecs(readDependencies(dir), specs), null, 2)}\n`);
}
