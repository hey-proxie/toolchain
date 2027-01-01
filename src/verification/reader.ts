/** Reading a verification document (HEY-683). What cannot be read is thrown on, so that it is never taken for a pass. */
import { KINDS, SCHEMA_VERSION, type VerificationDocument } from "./document.ts";
import { STATUSES } from "./status.ts";

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

const REQUIRED: [field: string, holds: (value: unknown) => boolean][] = [
  ["schemaVersion", (value) => value === SCHEMA_VERSION],
  ["kind", (value) => (KINDS as readonly unknown[]).includes(value)],
  ["status", (value) => (STATUSES as readonly unknown[]).includes(value)],
  ["toolchain", isObject],
  ["repository", isObject],
  ["configuration", Array.isArray],
  ["problems", Array.isArray],
];

/** The document in `text`, which must be exactly one. Unknown fields are kept and ignored. */
export function readVerificationDocument(text: string): VerificationDocument {
  const value: unknown = JSON.parse(text);
  if (!isObject(value)) throw new Error("not a verification document: not a JSON object");
  const wrong = REQUIRED.find(([field, holds]) => !holds(value[field]));
  if (wrong) throw new Error(`not a verification document: ${wrong[0]} is ${JSON.stringify(value[wrong[0]]) ?? "absent"}`);
  return value as VerificationDocument;
}

/**
 * Whether a document says that verification ran and passed. Only a `result` can: a plan or a doctor with status `pass` ran no test.
 * A `skipped` result counts only with its reason, and a file with no result never does.
 */
export function isVerifiedPass({ kind, status, reason, files, tests }: VerificationDocument): boolean {
  if (kind !== "result") return false;
  if (status === "skipped") return Boolean(reason) && (files?.missing.length ?? 0) === 0;
  // A pass with no record of its files and tests has no evidence, whatever it says of itself.
  return status === "pass" && files?.missing.length === 0 && (tests?.passed ?? 0) > 0;
}
