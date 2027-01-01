/**
 * WHICH FILES A REQUEST SELECTS (HEY-683): the one place it is decided. Until HEY-684 replaces it, `--changed` runs everything and says so.
 */
export type Mode = "full" | "changed";

export function selectionFor(mode: Mode): { reason: string; fallbackReasons: string[] } {
  if (mode === "full") return { reason: "full-run", fallbackReasons: [] };
  return { reason: "fallback-full-run", fallbackReasons: ["selection-not-available"] };
}
