/**
 * WHAT A CONSUMER IMPORTS FROM THE PACKAGE (HEY-682): each specifier its sources import and the names they take from it, so that the installed
 * package, today's and the candidate's, can be asked whether it still has them. A type has nothing to ask for at run time.
 */
export type Imports = Record<string, string[]>;

const STATEMENT = /^[ \t]*(?:import|export)\s+(type\s+)?([\w*\s,{}$]*?)\s*(?:from\s+)?["']([^"'\n]+)["']/gm;

/** The value names of an import clause: `default` for a default import, and none for `* as x` or a side effect. */
function namesOf(clause: string): string[] {
  const braces = /\{([^}]*)\}/.exec(clause)?.[1] ?? "";
  const named = braces.split(",").map((one) => one.trim()).filter((one) => one !== "" && !one.startsWith("type "));
  const before = clause.replace(/\{[^}]*\}/, "").split(",").map((one) => one.trim()).filter((one) => one !== "" && !one.startsWith("*"));
  return [...named.map((one) => one.split(/\s+as\s+/)[0]), ...(before.length > 0 ? ["default"] : [])];
}

export function usedImports(sources: string[], name: string): Imports {
  const found = new Map<string, Set<string>>();
  for (const text of sources) {
    for (const [, typeOnly, clause, specifier] of text.matchAll(STATEMENT)) {
      if (typeOnly !== undefined || !specifier.startsWith(`${name}/`) || specifier.endsWith(".json")) continue;
      const names = found.get(specifier) ?? new Set<string>();
      for (const one of namesOf(clause)) names.add(one);
      found.set(specifier, names);
    }
  }
  return Object.fromEntries([...found].sort(([a], [b]) => a.localeCompare(b)).map(([specifier, names]) => [specifier, [...names].sort()]));
}

/** Run from a folder that has the package installed: each specifier imports and has every name. */
export const USED_PROBE = `
const wanted = JSON.parse(process.env.USED_IMPORTS);
const failed = [];
for (const [specifier, names] of Object.entries(wanted)) {
  try {
    const found = await import(specifier);
    for (const name of names) if (!(name in found)) failed.push(specifier + " has no " + name);
  } catch (cause) {
    failed.push(specifier + " does not import: " + cause.message.split("\\n")[0]);
  }
}
if (failed.length > 0) console.error(failed.join("\\n"));
else console.log("every used name is there, from " + Object.keys(wanted).length + " specifiers");
process.exit(failed.length > 0 ? 1 : 0);
`;
