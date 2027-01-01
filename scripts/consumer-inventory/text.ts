/** What the reader knows about a path and a package name, in one place (HEY-681). */

export const byCodeUnit = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
export const sorted = (values: Iterable<string>): string[] => [...new Set(values)].sort(byCodeUnit);

export function sortedBy<T>(values: T[], key: (value: T) => string): T[] {
  return [...values].sort((a, b) => byCodeUnit(key(a), key(b)));
}

export const sortedRecord = (record: Record<string, unknown>): Record<string, string> =>
  Object.fromEntries(sortedBy(Object.entries(record), ([key]) => key).map(([key, value]) => [key, typeof value === "string" ? value : JSON.stringify(value)]));

/** A toolchain package under any scope: the scope changed once, and both names are in use. */
export const TOOLCHAIN_PACKAGE = /^@[a-z0-9._-]+\/toolchain$/i;
/** A mention of the package in a line of text, with the path under it. */
export const PACKAGE_MENTION = /@[a-z0-9._-]+\/toolchain(?![a-z0-9_-])(\/[A-Za-z0-9._/-]*[A-Za-z0-9_-])?/gi;
/** A call of a workflow the toolchain repository shares. */
export const SHARED_WORKFLOW = /^[A-Za-z0-9_.-]+\/toolchain\/\.github\/workflows\/([A-Za-z0-9_.-]+)\.ya?ml@(\S+)$/;
export const BINS = ["layout-check", "boundary-check", "js-to-ts", "dependabot-config"];

export const isCode = (path: string): boolean => /\.[cm]?[jt]sx?$/.test(path);
export const isTest = (path: string): boolean => /\.(test|spec)\.[cm]?[jt]sx?$|(^|\/)(tests?|__tests__)\//.test(path);
export const isFixture = (path: string): boolean => /(^|\/)(fixtures|__fixtures__)\/|\.fixtures\//.test(path);
export const isWorkflow = (path: string): boolean => /^\.github\/workflows\/[^/]+\.ya?ml$/.test(path);
export const isAction = (path: string): boolean => /(^|\/)action\.ya?ml$/.test(path);
export const isLockfile = (path: string): boolean => /(^|\/)(pnpm-lock\.yaml|package-lock\.json|yarn\.lock)$/.test(path);
export const isHistoricalFile = (path: string): boolean => /(^|\/)(CHANGELOG[^/]*|\.changeset\/.*|\.acceptance\/.*|adrs?\/.*)$/i.test(path);
export const isDocument = (path: string): boolean => /\.(md|mdx|rst|txt|adoc)$/i.test(path);

export const directoryOf = (path: string): string => (path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "");

export const lineAt = (text: string, offset: number): number => text.slice(0, offset).split("\n").length;

/** The export a path under the package means: `/dist/layout-check.mjs` and `/layout-check` are both `layout-check`. */
export function exportName(under: string | undefined): string | null {
  if (!under) return null;
  return under.slice(1).replace(/^dist\//, "").replace(/\.([cm]?js|d\.ts|ts)$/, "") || null;
}
