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

/**
 * The commands running the script `name` comes to, those of the scripts it runs by name in place of the call, each as its words. What a
 * shell makes of the text is the shell's: this is read only to say what a script asks for.
 */
export function expandedCommands(name: string, scripts: Record<string, string>, seen = new Set<string>()): string[][] {
  if (seen.has(name) || !Object.hasOwn(scripts, name)) return [];
  const below = new Set([...seen, name]);
  return commandsOf(scripts[name]).flatMap((words) => {
    const next = ranScript(words, scripts);
    return next === undefined ? [words] : expandedCommands(next, scripts, below);
  });
}

/** Of these rstest runs part of a suite, by what changed, by a shard or by a test's name, so its pass says nothing of the rest. */
const NARROWS = /^(?:--changed|--related|--findRelatedTests|--onlyFailures|-f|--shard|-t|--testNamePattern)(?:=|$)/;
const WATCHES = /^(?:watch|(?:--watch|-w)(?:=true)?)$/;

/** The calls of rstest among `commands` that run tests, each as the words after its name: `rstest list` and the like run none. */
export const testRunsOf = (commands: string[][]): string[][] =>
  commands.map(programOf).filter(([name, verb]) => name === "rstest" && !["list", "init", "merge-reports"].includes(verb)).map(([, ...args]) => args);

/** What the calls of rstest among `commands` ask for. */
export function rstestCallsOf(commands: string[][]): { runs: boolean; watches: boolean; narrows: string | undefined } {
  const calls = testRunsOf(commands);
  return {
    runs: calls.length > 0,
    watches: calls.some((args) => args.some((arg) => WATCHES.test(arg))),
    narrows: calls.flat().find((arg) => NARROWS.test(arg)),
  };
}

/** These change what the commands after them see, which a listing of test files would not. */
const CHANGES_THE_SHELL = new Set(["cd", "pushd", "export", "unset", "set", "source", "."]);
const RUNS_ANOTHER = new Set(["npx", "pnpm", "yarn", "exec"]);

/**
 * Whether test files appended to the `test` script reach its one run of rstest and nothing else: its commands are joined by `&&` alone, the
 * last one calls rstest itself, and that call has no argument but its config. No variable is set for it, and no command before it changes the
 * directory or the environment: rstest is asked which tests there are without the script, so it must see what the script's run sees.
 */
export function takesFiles(scripts: Record<string, string>): boolean {
  const script = scripts.test ?? "";
  if (/[|;<>#()`\n\\]|(?<!&)&(?!&)/.test(script)) return false;
  const last = commandsOf(script).at(-1);
  if (last === undefined || testRunsOf(expandedCommands("test", scripts)).length !== 1) return false;
  const [program, ...args] = programOf(last);
  if (!last.slice(0, last.length - args.length - 1).every((word) => RUNS_ANOTHER.has(word))) return false;
  if (commandsOf(script).some(([word]) => CHANGES_THE_SHELL.has(word))) return false;
  const rest = args[0] === "run" ? args.slice(1) : args;
  const isConfig = (arg: string, at: number): boolean => /^(?:--config|-c)(?:=|$)/.test(arg) || /^(?:--config|-c)$/.test(rest[at - 1] ?? "");
  return program === "rstest" && rest.every(isConfig);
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
