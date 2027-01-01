/** A gate is a list of named checks. Every one runs, so one red check does not hide another, and each failure is kept by name. */
export type Check = { name: string; run: () => string };
export type Failure = { name: string; message: string };
export type Print = (line: string) => void;

/** The one line a gate, or the whole check, ends in. */
export const resultLine = (gate: string, failures: Failure[]): string => `${gate}: ${failures.length === 0 ? "PASS" : "FAIL"}`;

export function runChecks(checks: Check[], print: Print = console.log): Failure[] {
  const failures: Failure[] = [];
  for (const { name, run } of checks) {
    try {
      print(run());
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      failures.push({ name, message });
      print(`${name}: FAIL ${message}`);
    }
  }
  return failures;
}
