/**
 * WHAT A CONSUMER IMPORTS FROM THE PACKAGE (HEY-682): each specifier its sources import and the names they take from it, so that the installed
 * package, today's and the candidate's, can be asked whether it still has them. A type has nothing to ask for at run time.
 */
import { blankComments } from "../../src/lib/blank-comments.ts";

export type Imports = Record<string, string[]>;

const STATEMENT = /^[ \t]*(?:import|export)\s+(type\s+)?([\w*\s,{}$]*?)\s*(?:from\s+)?["']([^"'\n]+)["']/gm;

/** The value names of an import clause: `default` for a default import, and none for `* as x` or a side effect. */
function namesOf(clause: string): string[] {
  const braces = /\{([^}]*)\}/.exec(clause)?.[1] ?? "";
  const named = braces.split(",").map((one) => one.trim()).filter((one) => one !== "" && !one.startsWith("type "));
  const before = clause.replace(/\{[^}]*\}/, "").split(",").map((one) => one.trim()).filter((one) => one !== "" && !one.startsWith("*"));
  return [...named.map((one) => one.split(/\s+as\s+/)[0]), ...(before.length > 0 ? ["default"] : [])];
}

/** Every import of the package in one source, as a specifier and the clause before it; an `import()` takes no name here. */
function importsIn(source: string): { clause: string; specifier: string }[] {
  const code = blankComments(source);
  const statements = [...code.matchAll(STATEMENT)].filter(([, typeOnly]) => typeOnly === undefined).map(([, , clause, specifier]) => ({ clause, specifier }));
  return [...statements, ...[...code.matchAll(DYNAMIC)].map(([, specifier]) => ({ clause: "", specifier }))];
}

export function usedImports(sources: string[], name: string): Imports {
  const found = new Map<string, Set<string>>();
  const own = sources.flatMap(importsIn).filter(({ specifier }) => specifier.startsWith(`${name}/`) && !specifier.endsWith(".json"));
  for (const { clause, specifier } of own) {
    const names = found.get(specifier) ?? new Set<string>();
    for (const one of namesOf(clause)) names.add(one);
    found.set(specifier, names);
  }
  return Object.fromEntries([...found].sort(([a], [b]) => a.localeCompare(b)).map(([specifier, names]) => [specifier, [...names].sort()]));
}

const DYNAMIC = /\bimport\(\s*["']([^"'\n]+)["']\s*\)/g;

/** One line of the probe's output for each name or specifier that is not there, so that each is compared with today's by itself. */
export const MISSING = "MISSING ";

/** Run from a folder that has the package installed: each specifier imports and has every name. */
export const USED_PROBE = `
const wanted = Object.entries(JSON.parse(process.env.USED_IMPORTS));
let present = 0;
let missing = 0;
const miss = (what) => { missing += 1; console.log("${MISSING}" + what); };
for (const [specifier, names] of wanted) {
  try {
    const found = await import(specifier);
    present += 1;
    for (const name of names) if (name in found) present += 1; else miss(specifier + " has no " + name);
  } catch (cause) {
    miss(specifier + " does not import: " + cause.code);
    for (const name of names) miss(specifier + " has no " + name);
  }
}
console.log("present " + present + " of " + (present + missing) + " specifiers and names, from " + wanted.length + " specifiers");
process.exit(missing > 0 ? 1 : 0);
`;
