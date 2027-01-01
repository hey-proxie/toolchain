/** The statuses of a stage and of a whole answer, and how they combine into an exit code (HEY-683). */
import { constants } from "node:os";

/** Worst first: the worst stage decides the whole. */
export const STATUSES = ["failed", "infrastructure-error", "cancelled", "incomplete", "refused", "pass", "skipped"] as const;
export type Status = (typeof STATUSES)[number];

/** What one stage came to. A stage with no `status` has no result, and `skipped` needs a `reason`. */
export type StageOutcome = { status?: Status; reason?: string };

const settled = ({ status, reason }: StageOutcome): Status => (status === undefined || (status === "skipped" && !reason) ? "incomplete" : status);

/** The status of a run made of `stages`. Never green by accident: no stage at all, or one with no result, is `incomplete`. */
export function combineStatus(stages: StageOutcome[]): Status {
  const statuses = new Set(stages.map(settled));
  // A skipped stage beside a passed one leaves the run a pass, which the order of `STATUSES` says.
  return STATUSES.find((status) => statuses.has(status)) ?? "incomplete";
}

const EXIT: Record<Status, number> = {
  pass: 0, skipped: 0, failed: 1, incomplete: 1, refused: 1, cancelled: 1, "infrastructure-error": 2,
};

/** The exit code of an answer. A run a signal ended exits 128 plus the signal's number, whatever its status. */
export function exitCodeFor(status: Status, signal?: NodeJS.Signals | null): number {
  return signal ? 128 + constants.signals[signal] : EXIT[status];
}
