/** `selection` of `toolchain.config.json` (HEY-684): the repository's own policy, read as data. */
import type { Problem } from "./document.ts";

export type SelectionSettings = { mode: "shadow" | "on"; always: string[]; ignore: string[] };

const KEYS = new Set(["mode", "always", "ignore"]);

const areGlobs = (value: unknown): value is string[] => Array.isArray(value) && value.every((glob) => typeof glob === "string");

function wrongIn(given: unknown): string[] {
  if (typeof given !== "object" || given === null || Array.isArray(given)) return ["is not an object"];
  const { mode, always, ignore } = given as Record<string, unknown>;
  return [
    ...Object.keys(given).filter((key) => !KEYS.has(key)).map((key) => `has the unknown key ${key}`),
    ...(mode === undefined || mode === "shadow" || mode === "on" ? [] : ['has a "mode" that is not "shadow" or "on"']),
    ...Object.entries({ always, ignore }).filter(([, value]) => value !== undefined && !areGlobs(value)).map(([key]) => `has an "${key}" that is not a list of globs`),
  ];
}

/** Shadow where the repository says nothing, or says it wrongly: a wrong value is refused, and never selects less. */
export function selectionSettings(overrides: Record<string, unknown>): { settings: SelectionSettings; problems: Problem[] } {
  const defaults: SelectionSettings = { mode: "shadow", always: [], ignore: [] };
  const given = overrides.selection;
  if (given === undefined) return { settings: defaults, problems: [] };
  const problems = wrongIn(given).map((why): Problem => ({ code: "OVERRIDE_INVALID", path: "toolchain.config.json", message: `"selection" of toolchain.config.json ${why}` }));
  return { settings: problems.length > 0 ? defaults : { ...defaults, ...(given as Partial<SelectionSettings>) }, problems };
}
