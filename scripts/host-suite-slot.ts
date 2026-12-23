/**
 * THIS REPOSITORY'S SUITE TAKES ONE OF THE HOST'S SUITE SLOTS (HEY-298), where the host has atomaut, so that its runs and atomaut's share one lock and one limit.
 * The slot is atomaut's `holdSuiteSlot`, loaded at run time from the installed tool: a copy here could drift, and two locks would not limit each other.
 * The published package learns nothing of slots, and a machine with no atomaut needs nothing.
 */
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

/** Takes a slot for this process until it ends. It throws when the host limits suites and cannot give a slot. */
type HoldSuiteSlot = (request: { label: string }) => Promise<void>;

/** `checkout` is what the slot's holder is called; the rest is for a test. */
export interface HostSuiteSlotRequest {
  checkout: string;
  toolDir?: string;
  env?: Record<string, string | undefined>;
  write?: (text: string) => void;
}

/**
 * Hold a host suite slot for this process. With `CI` set or no tool folder it does nothing. A tool whose slot module cannot be used costs one line, since a
 * change in atomaut must not stop these tests. A refused slot is thrown, so the suite does not run without the limit.
 */
export async function holdHostSuiteSlot(request: HostSuiteSlotRequest): Promise<void> {
  const { checkout, toolDir = join(homedir(), ".atomaut", "tool", "current"), env = process.env } = request;
  if (env.CI || !existsSync(toolDir)) return;
  const { write = (text: string) => process.stderr.write(text) } = request;
  const hold = await loadHoldSuiteSlot(join(toolDir, "src", "suite-slot-hold.ts"), write);
  await hold?.({ label: `rstest (${checkout})` });
}

/** The `holdSuiteSlot` of the module at `path`, or null after saying why there is none. */
async function loadHoldSuiteSlot(path: string, write: (text: string) => void): Promise<HoldSuiteSlot | null> {
  const unused = (why: string): null => {
    write(`host-suite-slot: ${path} ${why.replace(/\s+/g, " ")}, so this suite runs with no slot\n`);
    return null;
  };
  try {
    const { holdSuiteSlot } = (await import(pathToFileURL(path).href)) as { holdSuiteSlot?: unknown };
    return typeof holdSuiteSlot === "function" ? (holdSuiteSlot as HoldSuiteSlot) : unused("has no holdSuiteSlot");
  } catch (error) {
    return unused(`does not load (${(error as Error).message})`);
  }
}
