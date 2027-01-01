/**
 * WHO USES THE TOOLCHAIN, WHICH PARTS, AND AT WHICH VERSION (HEY-681). A maintainers' script, not part of the package: it only reads.
 * It never installs, imports or runs anything from a repository it reads; it reads the committed objects of one revision.
 *
 *   tsx scripts/consumer-inventory.ts --org <org> [--also <owner/repo>]... --out <dir>
 *   tsx scripts/consumer-inventory.ts --checkouts <dir> [--expect <revisions.json>] --out <dir>     # no network, no token
 *
 * It writes `inventory.json`, `inventory.md` and `revisions.json` into `--out`. The same revisions and records give the same bytes.
 * `--exceptions <file>` (default: `exceptions.json` in `--out`, when there is one) and `--reference <file>` add what a person recorded.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import type { Inventory, Records, Reference, RepositorySource } from "./consumer-inventory/types.ts";
import { type Expected, collectCheckouts, collectLive } from "./consumer-inventory/collect.ts";
import { inventoryOf } from "./consumer-inventory/inventory.ts";
import { renderMarkdown } from "./consumer-inventory/render.ts";

const OPTIONS = {
  org: { type: "string", multiple: true },
  also: { type: "string", multiple: true },
  checkouts: { type: "string" },
  expect: { type: "string" },
  "include-private": { type: "boolean" },
  exceptions: { type: "string" },
  reference: { type: "string" },
  out: { type: "string" },
} as const;

type Options = ReturnType<typeof parseArgs<{ options: typeof OPTIONS }>>["values"];

const readJson = <T>(file: string): T => JSON.parse(readFileSync(file, "utf8")) as T;

/** Runs `read` over the sources while they are readable: a live scan's clones are needed until calls are followed, then removed. */
function withSources<T>(options: Options, read: (sources: RepositorySource[]) => T): T {
  if (options.checkouts) {
    if (options.org || options.also) throw new Error("--checkouts reads only what is supplied: leave out --org and --also");
    return read(collectCheckouts(options.checkouts, options.expect ? readJson<Expected[]>(options.expect) : []));
  }
  if (!options.org && !options.also) throw new Error("give --checkouts <dir>, or --org <org> or --also <owner/repo>");
  const into = mkdtempSync(join(tmpdir(), "consumer-inventory-"));
  try {
    return read(collectLive({ organisations: options.org ?? [], also: options.also ?? [], into, includePrivate: options["include-private"] ?? false }));
  } finally {
    rmSync(into, { recursive: true, force: true });
  }
}

type Recorded = Records & { outOfScope?: { repository: string; reason: string }[] };

function recorded(options: Options, out: string): Recorded {
  const file = options.exceptions ?? join(out, "exceptions.json");
  if (!options.exceptions && !existsSync(file)) return { exceptions: [], constraints: [] };
  return { ...{ exceptions: [], constraints: [] }, ...readJson<Partial<Recorded>>(file) };
}

function write(inventory: Inventory, out: string): void {
  const json = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, "inventory.json"), json(inventory));
  writeFileSync(join(out, "inventory.md"), renderMarkdown(inventory));
  writeFileSync(join(out, "revisions.json"), json(inventory.repositories.map(({ name, state, reason, defaultBranch, commit }) => ({ name, state, reason, defaultBranch, commit }))));
}

export function main(argv: string[]): Inventory {
  const { values } = parseArgs({ args: argv, options: OPTIONS });
  if (!values.out) throw new Error("give --out <dir>");
  const records = recorded(values, values.out);
  const reference = values.reference ? readJson<Reference>(values.reference) : null;
  const outOfScope = new Map((records.outOfScope ?? []).map((entry) => [entry.repository, entry.reason]));
  const inventory = withSources(values, (sources) => inventoryOf(sources, { records, outOfScope, reference }));
  write(inventory, values.out);
  return inventory;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const inventory = main(process.argv.slice(2));
  const read = inventory.repositories.filter((repository) => repository.state === "read").length;
  console.log(`consumer inventory: ${read} of ${inventory.repositories.length} repositories read, scanned ${new Date().toISOString()}`);
}
