/**
 * THE VERIFICATION DOCUMENT (HEY-683): what `toolchain capabilities`, `doctor` and `check` answer with `--json`, the rules that decide its
 * status and exit code, and the reader of it. The JSON Schema is `schemas/verification.v1.json`.
 *
 * VERSIONING: adding a field keeps `schemaVersion` 1; removing one, or changing what it means, needs 2. A reader ignores what it does not know.
 */
export { SCHEMA_VERSION, KINDS, type Kind, type VerificationDocument, type Problem, type ProblemCode, type Check, type SelectedFile,
  type Selection, type SelectionReport, type Stage, type Repository, type Setting } from "./verification/document.ts";
export { STATUSES, combineStatus, exitCodeFor, type Status, type StageOutcome } from "./verification/status.ts";
export { readVerificationDocument, isVerifiedPass } from "./verification/reader.ts";
export type { Provider, Discovered, Scope } from "./verification/provider.ts";
