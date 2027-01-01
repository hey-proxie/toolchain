/** What the reader knows about a path and a package name, in one place (HEY-681). */

/** The mappings of a list read from somebody's file: anything else in it, or a value that is no list, is nothing. */
export const recordsIn = (value: unknown): Record<string, unknown>[] =>
  (Array.isArray(value) ? value : []).filter((entry): entry is Record<string, unknown> => typeof entry === "object" && entry !== null);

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
/** The same two mentions as code writes them, where a slash or a dot may be escaped, as in a regular expression. */
export const CODE_MENTION = /@[a-z0-9._-]+\\?\/toolchain(?![a-z0-9_-])((?:\\?\/(?:\\\.|[A-Za-z0-9._-])*[A-Za-z0-9_-])+)?/gi;
/** A shared workflow named anywhere in a line. It starts only where a name starts, or a long line costs its length squared. */
export const NAMED_WORKFLOW = /(?<![A-Za-z0-9_.-])[A-Za-z0-9_.-]+\\?\/toolchain\\?\/\\?\.github\\?\/workflows\\?\/([A-Za-z0-9_-]+)\\?\.ya?ml/g;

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

/** The 1-based line of an offset, found without reading the text again for each one asked. */
export function lineFinder(text: string): (offset: number) => number {
  const starts = [0];
  for (let at = text.indexOf("\n"); at >= 0; at = text.indexOf("\n", at + 1)) starts.push(at + 1);
  return (offset) => {
    let [low, high] = [0, starts.length - 1];
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      if (starts[middle] <= offset) low = middle;
      else high = middle - 1;
    }
    return low + 1;
  };
}

/** The export a path under the package means: `/dist/layout-check.mjs` and `/layout-check` are both `layout-check`. */
export function exportName(under: string | undefined): string | null {
  if (!under) return null;
  return under.slice(1).replace(/^dist\//, "").replace(/\.([cm]?js|d\.ts|ts)$/, "") || null;
}
