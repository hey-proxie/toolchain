/** What the scripts of a `package.json` call, read from their text (HEY-683). */

/** Words that start another command and are not it. */
const RUNNERS = new Set(["npx", "pnpm", "yarn", "npm", "exec", "dlx", "bunx", "cross-env", "env"]);
const PACKAGE_MANAGERS = new Set(["npm", "pnpm", "yarn"]);

const unquoted = (word: string): string => word.replace(/^(["'])(.*)\1$/, "$2");

/** The commands of a script, each as its words. */
export function commandsOf(script: string): string[][] {
  return script.split(/&&|\|\||[;|&\n]/).map((command) => (command.match(/"[^"]*"|'[^']*'|\S+/g) ?? []).map(unquoted))
    .filter((words) => words.length > 0);
}

/** The words from the program a command runs: its variables and runners dropped, and the program named without its directory. */
function programOf(words: string[]): string[] {
  let at = 0;
  while (at < words.length - 1 && (RUNNERS.has(words[at]) || /^[A-Za-z_]\w*=/.test(words[at]) || words[at].startsWith("-"))) at += 1;
  return [words[at].split("/").at(-1) ?? "", ...words.slice(at + 1)];
}

/** The commands of `script` that run `program`, each as the words after its name. */
export function callsOf(script: string, program: string): string[][] {
  return commandsOf(script).map(programOf).filter(([name]) => name === program).map(([, ...args]) => args);
}

/** One call of rstest as a script writes it: the variables set before it, and the words after its name and verb. */
export type Invocation = { env: Record<string, string>; args: string[] };

const ASSIGNMENT = /^([A-Za-z_]\w*)=(.*)$/s;
/** What is left of `2>&1` once the script is split at `&`, and the other redirections. */
const REDIRECTION = /^(?:\d*(?:>>?|<).*|\d)$/;
/** Of these the script runs the suite once; `rstest list` and the like run no test. */
const NOT_A_RUN = new Set(["list", "init", "merge-reports"]);

function withoutRedirections(args: string[]): string[] {
  const first = args.findIndex((arg) => /^\d*(?:>|<)/.test(arg));
  return first < 0 ? args : args.filter((arg, at) => at < first || !(REDIRECTION.test(arg) || /^\d*(?:>>?|<)$/.test(args[at - 1] ?? "")));
}

const watches = (args: string[]): boolean =>
  args[0] === "watch" || args.some((arg) => /^(?:--watch|-w)(?:=true)?$/.test(arg));

/**
 * The runs of rstest `script` asks for, each one-shot: a call without a verb is a run. `watches` never ends by itself, and `expands` needs a
 * shell, which `check` does not use.
 */
export function runsOf(script: string): { runs: Invocation[]; watches: boolean; expands: boolean } {
  const calls = commandsOf(script).flatMap((words) => {
    const [name, ...rest] = programOf(words);
    if (name !== "rstest" || NOT_A_RUN.has(rest[0])) return [];
    const assigned = words.slice(0, words.length - rest.length - 1).flatMap((word) => {
      const match = ASSIGNMENT.exec(word);
      return match ? [[match[1], unquoted(match[2])]] : [];
    });
    const args = withoutRedirections(rest);
    return [{ env: Object.fromEntries(assigned) as Record<string, string>, args }];
  });
  return {
    runs: calls.map(({ env, args }) => ({ env, args: args[0] === "run" ? args.slice(1) : args })),
    watches: calls.some(({ args }) => watches(args)),
    expands: calls.some(({ env, args }) => [...args, ...Object.values(env)].some((word) => word.includes("$"))),
  };
}

/** Whether the script does more than call rstest, which `check` then does not run. */
export const doesMoreThanRstest = (script: string): boolean => commandsOf(script).some((words) => programOf(words)[0] !== "rstest" && !/^\d+$/.test(words.join("")));

/** The value of `--config` or `-c` in one call. */
export function configFlagOf(args: string[]): string | undefined {
  const at = args.findIndex((arg) => arg === "--config" || arg === "-c");
  if (at >= 0) return args[at + 1];
  return args.find((arg) => arg.startsWith("--config="))?.slice("--config=".length);
}

/** The script a command runs by name (`npm run x`, `pnpm x`, `yarn x`, `npm test`), when `scripts` has it. */
function ranScript(words: string[], scripts: Record<string, string>): string | undefined {
  const [manager, ...rest] = words;
  if (!PACKAGE_MANAGERS.has(manager)) return undefined;
  const args = rest.filter((word) => !word.startsWith("-"));
  const name = args[0] === "run" || args[0] === "run-script" ? args[1] : args[0];
  return name !== undefined && Object.hasOwn(scripts, name) ? name : undefined;
}

/** Whether running the script `name` reaches `toolchain check`, through any number of scripts it runs. */
export function reachesCheck(name: string, scripts: Record<string, string>, seen = new Set<string>()): boolean {
  if (seen.has(name) || !Object.hasOwn(scripts, name)) return false;
  seen.add(name);
  const script = scripts[name];
  if (callsOf(script, "toolchain").some((args) => args[0] === "check")) return true;
  return commandsOf(script).some((words) => {
    const next = ranScript(words, scripts);
    return next !== undefined && reachesCheck(next, scripts, seen);
  });
}
