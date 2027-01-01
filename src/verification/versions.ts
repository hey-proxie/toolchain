/** The version ranges this package declares (`^a.b.c`, `>=a.b.c`, joined by `||`), judged without a dependency (HEY-683). */
type Version = [number, number, number];

const parts = (text: string): Version => {
  const [major = 0, minor = 0, patch = 0] = text.split(".").map((part) => Number.parseInt(part, 10));
  return [major, minor, patch];
};

function compare(left: Version, right: Version): number {
  const at = left.findIndex((part, index) => part !== right[index]);
  return at < 0 ? 0 : left[at] - right[at];
}

/** A caret keeps the first number that is not 0: `^0.12.3` is 0.12 from patch 3, not 0.13. */
function withinCaret(version: Version, floor: Version): boolean {
  const kept = floor[0] > 0 ? 1 : floor[1] > 0 ? 2 : 3;
  return version.slice(0, kept).every((part, index) => part === floor[index]) && compare(version, floor) >= 0;
}

/** A pre-release (`1.0.0-rc.1`) satisfies no range here. */
export function satisfies(version: string, range: string): boolean {
  if (version.includes("-")) return false;
  return range.split("||").map((part) => part.trim()).some((part) => {
    if (part.startsWith("^")) return withinCaret(parts(version), parts(part.slice(1)));
    if (part.startsWith(">=")) return compare(parts(version), parts(part.slice(2).trim())) >= 0;
    throw new Error(`a range this check cannot read: ${part}`);
  });
}
