/** The document as lines for a person (HEY-683). Their wording is no contract: a program reads `--json`. */
import type { VerificationDocument } from "./document.ts";

function selectedLine({ check, files, reason }: NonNullable<VerificationDocument["selected"]>[number]): string {
  return files === null ? `  ${check}: files not known (${reason})` : `  ${check}: ${files.length} files (${reason})`;
}

export function describeDocument(document: VerificationDocument): string {
  const { kind, status, reason, checks = [], unmanaged = [], selected = [], fallbackReasons = [], selection, stages = [], files, tests, problems } = document;
  return [
    `toolchain ${kind}: ${status}${reason ? ` (${reason})` : ""}`,
    ...checks.map(({ id, config, cost }) => `  check ${id}: ${config ?? "rstest defaults"}, ${cost.testFilesByName} test files by name`),
    ...unmanaged.map(({ scope, script }) => `  not run by check: the "${script}" script of ${scope}`),
    ...selected.map(selectedLine),
    ...fallbackReasons.map((why) => `  fallback: ${why}`),
    ...(selection?.wouldSelect ?? []).map((one) => `  would select (${selection?.mode}) ${selectedLine(one).trim()}`),
    ...(selection?.missed ?? []).map((path) => `  missed by selection: ${path}`),
    ...stages.map((stage) => `  ${stage.name}: ${stage.status}${stage.reason ? ` (${stage.reason})` : ""}`),
    ...(tests ? [`  tests: ${tests.passed} passed, ${tests.failed} failed, ${tests.skipped} skipped, ${tests.todo} todo`] : []),
    ...(files?.missing ?? []).map(({ path }) => `  no result: ${path}`),
    ...problems.map(({ code, message, command }) => `  ${code}: ${message}${command ? ` -- run: ${command}` : ""}`),
  ].join("\n");
}
