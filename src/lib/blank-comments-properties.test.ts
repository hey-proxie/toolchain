/**
 * HEY-686: generated modules, and damaged copies of them, read by `blankComments` and `localImports` and held to TypeScript's parser. The seed is fixed, so a run repeats.
 * `BLANK_COMMENTS_SEED` and `BLANK_COMMENTS_RUNS` search further; a failure names the seed and gives the text, made as small as removing pieces of it can.
 *
 * KNOWN LIMITS, which the generator therefore does not write. A `/` is read as a division after a `}` on the same line, after a name and after a string, although a regex literal may stand
 * there where a statement ends without a `;`, or in text TypeScript's parser lets pass. An element that begins a statement there is read as less-than. What follows a non-null `!` with a
 * space before it is read as what follows `!`. A damaged copy can make one of these by chance, and is then held to its offsets and lines only.
 */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import ts from "typescript";
import { blankComments, isJsxFile } from "./blank-comments.ts";
import { blankedByTypescript, REPLACED_BLANKERS } from "./blank-comments.fixtures/typescript-comments.ts";
import { localImports } from "./local-import-closure.ts";

const SEED = Number(process.env.BLANK_COMMENTS_SEED ?? 686);
const RUNS = Number(process.env.BLANK_COMMENTS_RUNS ?? 2000);
const TARGETS = ["m0", "m1", "m2"];

type Random = (below: number) => number;
type Writer = Readonly<{ random: Random; jsx: boolean; depth: number }>;
type Source = Readonly<{ path: string; text: string }>;

/** Mulberry32: whole numbers below `below`, the same ones for the same seed. */
function randomFrom(seed: number): Random {
  let state = seed >>> 0;
  return (below) => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) % below;
  };
}

const pick = <T>(random: Random, from: readonly T[]): T => from[random(from.length)];
const deeper = (writer: Writer): Writer => ({ ...writer, depth: writer.depth + 1 });

const STRINGS = [`"agent/*"`, `'//x'`, `"a\\"/*b"`, `'it\\'s \`'`, `"http://x.test"`, `'x\\\n/*'`, `"*/"`, `"\\\\"`];
const REGEXES = ["/`/", "/'/g", "/a\\//", "/\\/*/", "/[/]\"/", "/[\\]/`]/u", "/\\\\/", "/[//]*/"];
const COMMENTS = ["/* c */", "/* ' ` \" */", "/** @see {@link a} */", "/* // */", "/*\n two */", "/**/"];
const LINE_COMMENTS = ["// c", "// it's `", "// /*", "// */", "//"];
const ATOMS = ["a", "b.c", "12", "é", "o.in", "x!", "y[0]", "(a)", "f(b)"];
const JSX_TEXTS = ["it's", "`", "see http://x.test", "agent/*", "/* text */", "// text", "a ) b", "\"", " "];

/** Space, which may hold a comment, between two tokens. */
function gap({ random }: Writer): string {
  const kind = random(12);
  if (kind === 0) return ` ${pick(random, COMMENTS)} `;
  if (kind === 1) return ` ${pick(random, LINE_COMMENTS)}\n`;
  return kind === 2 ? "\n" : " ";
}

const LEAVES: readonly ((writer: Writer) => string)[] = [
  ({ random }) => pick(random, ATOMS),
  ({ random }) => pick(random, STRINGS),
  ({ random }) => pick(random, REGEXES),
  (writer) => `${pick(writer.random, ATOMS)}${gap(writer)}/${gap(writer)}2`,
];

const NESTED: readonly ((writer: Writer) => string)[] = [
  (writer) => `\`t /* \\\` \\\${ $ // \${${gap(writer)}${expression(writer)}${gap(writer)}} } /*\``,
  (writer) => `f(${gap(writer)}${expression(writer)},${gap(writer)}${expression(writer)})`,
  (writer) => `[${expression(writer)},${gap(writer)}...${expression(writer)}]`,
  (writer) => `({ k:${gap(writer)}${expression(writer)} })`,
  (writer) => `(() => {${statement(writer)}\n})`,
  (writer) => `typeof${gap(writer)}${expression(writer)}`,
  (writer) => `(${expression(writer)}) / ${expression(writer)}`,
];

const ELEMENTS: readonly ((writer: Writer) => string)[] = [
  (writer) => `<a.b${gap(writer)}c="/* \\"${gap(writer)}d={${expression(writer)}}${gap(writer)}/>`,
  (writer) => `<p${gap(writer)}>${children(writer)}</p>`,
  (writer) => `<>${children(writer)}</>`,
];

function children(writer: Writer): string {
  const { random } = writer;
  const child = (): string => {
    const kind = random(writer.depth < 5 ? 3 : 2);
    if (kind === 0) return pick(random, JSX_TEXTS);
    if (kind === 1) return `{${gap(writer)}${expression(deeper(writer))}${gap(writer)}}`;
    return pick(random, ELEMENTS)(deeper(writer));
  };
  return Array.from({ length: random(4) }, child).join("");
}

function expression(writer: Writer): string {
  const { random, jsx, depth } = writer;
  if (depth >= 5 || random(2) === 0) return pick(random, LEAVES)(writer);
  if (jsx && random(3) === 0) return pick(random, ELEMENTS)(deeper(writer));
  return pick(random, NESTED)(deeper(writer));
}

const STATEMENTS: readonly ((writer: Writer) => string)[] = [
  (writer) => `const v =${gap(writer)}${expression(writer)};`,
  (writer) => `if (${expression(writer)})${gap(writer)}${pick(writer.random, REGEXES)}.test(s);`,
  (writer) => `\n${pick(writer.random, REGEXES)}.test(s);`,
  (writer) => `{${gap(writer)}${writer.depth < 5 ? statement(deeper(writer)) : ""}\n}`,
  (writer) => `function g() { return${pick(writer.random, [" ", " /* r */ "])}${expression(writer)}; }`,
  (writer) => (writer.jsx ? "const h = <T,>(x: T) => x;" : "const h = <T>(x: T) => <any>x;"),
];

const statement = (writer: Writer): string => pick(writer.random, STATEMENTS)(writer);

const IMPORTS: readonly ((target: string, writer: Writer) => string)[] = [
  (target, writer) => `import${gap(writer)}{ x } from${gap(writer)}"./${target}";`,
  (target) => `import type { T } from './${target}';`,
  (target, writer) => `export * from${gap(writer)}"./${target}";`,
  (target, writer) => `const m = await import(${gap(writer)}"./${target}"${gap(writer)});`,
  (target) => `// import gone from "./${target}";\n`,
  (target) => `/* export * from "./${target}"; */`,
];

/** One module, sometimes a `.tsx` one, sometimes with CRLF line ends, and now and then one piece of it nested 40 deep. */
function moduleFrom(random: Random): Source {
  const jsx = random(2) === 0;
  const writer: Writer = { random, jsx, depth: 0 };
  const lines = Array.from({ length: 1 + random(6) }, () => (random(4) === 0 ? pick(random, IMPORTS)(pick(random, TARGETS), writer) : statement(writer)) + gap(writer));
  if (random(50) === 0) lines.push(`const d = ${"`${ {a:".repeat(40)}${pick(random, REGEXES)}${"} }`".repeat(40)}; // deep`);
  const text = lines.join("\n");
  return { path: jsx ? "case.tsx" : "case.ts", text: random(3) === 0 ? text.replaceAll("\n", "\r\n") : text };
}

/** `source` made malformed: a piece cut out or written twice, or a closing tag given another name. */
function damaged({ path, text }: Source, random: Random): Source {
  const at = random(text.length + 1);
  const end = at + 1 + random(12);
  const kind = random(3);
  if (kind === 0) return { path, text: text.slice(0, at) + text.slice(end) };
  if (kind === 1) return { path, text: text.slice(0, end) + text.slice(at) };
  return { path, text: text.replace("</p>", "</q>") };
}

function parses({ path, text }: Source): boolean {
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest) as ts.SourceFile & { parseDiagnostics: readonly ts.Diagnostic[] };
  return source.parseDiagnostics.length === 0;
}

/** Whether `node` begins a statement of a file or a block: there a `;` may have been left out before it. */
function beginsAStatement(node: ts.Node, file: ts.SourceFile): boolean {
  for (let outer = node.parent; outer.getStart(file) === node.getStart(file); outer = outer.parent) {
    if (ts.isExpressionStatement(outer)) return ts.isBlock(outer.parent) || ts.isSourceFile(outer.parent);
  }
  return false;
}

/**
 * Whether `source`, which TypeScript accepts, holds one of the known limits, as a damaged copy can: a regex literal where `blankComments` reads a division, an element where it reads
 * less-than, or a non-null `!` after a space.
 */
function hasKnownLimit({ path, text }: Source): boolean {
  const file = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
  const code = blankedByTypescript(path, text);
  const before = (node: ts.Node): string => code.slice(0, node.getStart(file)).trimEnd();
  const readsAsDivision = (node: ts.Node): boolean => {
    // A module is named by a string; the parser lets a regex literal pass there too.
    if (ts.findAncestor(node, (outer) => ts.isImportDeclaration(outer) || ts.isExportDeclaration(outer)) !== undefined) return true;
    if (!beginsAStatement(node, file)) return false;
    if (before(node).endsWith("}")) return !/[\r\n]\s*$/.test(text.slice(0, node.getStart(file)));
    return /[^;{]$/.test(before(node));
  };
  const readsAsLessThan = (node: ts.Node): boolean =>
    (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node) || ts.isJsxFragment(node))
    && !ts.isJsxElement(node.parent) && !ts.isJsxFragment(node.parent)
    && /[\])}"']$/.test(before(node));
  const limitAt = (node: ts.Node): boolean => {
    if (node.kind === ts.SyntaxKind.RegularExpressionLiteral && readsAsDivision(node)) return true;
    if (readsAsLessThan(node)) return true;
    if (ts.isNonNullExpression(node) && /\s!$/.test(text.slice(0, node.end))) return true;
    return ts.forEachChild(node, limitAt) ?? false;
  };
  return limitAt(file);
}

/** What is wrong with the reading of `source`, or null: offsets and lines must hold for any text, and the comments must be TypeScript's for a text it accepts, unless `excused`. */
function fault(source: Source, excused: (source: Source) => boolean): string | null {
  const { path, text } = source;
  const blanked = blankComments(text, { jsx: isJsxFile(path) });
  if (blanked.length !== text.length) return "the length changed";
  const changed = [...blanked.split("")].some((character, at) => character !== text[at] && (character !== " " || /[\r\n]/.test(text[at])));
  if (changed) return "a character became something other than a space, or a line break was lost";
  return parses(source) && blanked !== blankedByTypescript(path, text) && !excused(source) ? "the comments are not TypeScript's" : null;
}

/** `source` with every piece removed that it fails without removing. */
function shrunk(source: Source, excused: (source: Source) => boolean): Source {
  let { text } = source;
  for (let size = Math.ceil(text.length / 2); size > 0; size = Math.floor(size / 2)) {
    for (let at = 0; at < text.length; ) {
      const smaller = text.slice(0, at) + text.slice(at + size);
      if (fault({ ...source, text: smaller }, excused) === null) at += size;
      else text = smaller;
    }
  }
  return { ...source, text };
}

function assertReadRight(source: Source, excused: (source: Source) => boolean = () => false): void {
  if (fault(source, excused) === null) return;
  const small = shrunk(source, excused);
  assert.fail(`seed ${SEED}, ${small.path}: ${fault(small, excused)}: ${JSON.stringify(small.text)}`);
}

function generated(): Source[] {
  const random = randomFrom(SEED);
  return Array.from({ length: RUNS }, () => moduleFrom(random));
}

/** What `blankComments` is to make of a line of `/ [ ] \\ * = a`, spaces and U+2028, with each `/` asked on its own whether a regex literal closes from it. */
function blankedOneSlashAtATime(text: string): string {
  const literal = /\/(?:\\.|\[(?:\\.|[^\]\\\n\r])*\]|[^\\/[\n\r])+\/[a-z]*/y;
  const characters = text.split("");
  let operand = false;
  for (let at = 0; at < text.length; ) {
    const closer = text.startsWith("/*", at) ? text.indexOf("*/", at + 2) : -1;
    literal.lastIndex = at;
    if (text.startsWith("//", at) || closer !== -1) {
      const end = closer === -1 ? text.length : closer + 2;
      characters.fill(" ", at, end);
      at = end;
    } else if (text[at] === " " || text[at] === "\u2028") at++;
    else if (text[at] === "/" && !operand && literal.test(text)) {
      at = literal.lastIndex;
      operand = true;
    } else {
      operand = text[at] === "a" || text[at] === "]";
      at++;
    }
  }
  return characters.join("");
}

test(`blankComments reads a line after a regex literal that never closed as if each later / were asked on its own (seed ${SEED})`, () => {
  const random = randomFrom(SEED + 2);
  for (let run = 0; run < 10 * RUNS; run++) {
    // A `\\` before U+2028 fails the first attempt whatever follows, on the same line as all of it.
    const text = `/\\\u2028${Array.from({ length: random(30) }, () => pick(random, ["/", "/", "[", "]", "\\", "a", "=", " ", "*"])).join("")}`;
    assert.equal(blankComments(text), blankedOneSlashAtATime(text), `seed ${SEED}: ${JSON.stringify(text)}`);
  }
});

test(`blankComments reads ${RUNS} generated modules as TypeScript does (seed ${SEED})`, () => {
  const sources = generated();
  for (const source of sources) assertReadRight(source);
  // A generator that writes what TypeScript refuses would leave the comparison out without a word.
  const accepted = sources.filter(parses);
  assert.equal(accepted.length, sources.length, JSON.stringify(sources.find((source) => !parses(source))));
  assert.ok(accepted.some(({ path }) => path === "case.tsx") && accepted.some(({ text }) => text.includes("\r\n")));
});

test(`blankComments keeps offsets and lines of ${RUNS} damaged modules, and reads those TypeScript accepts as it does (seed ${SEED})`, () => {
  const random = randomFrom(SEED + 1);
  const sources = generated().map((source) => damaged(source, random));
  for (const source of sources) assertReadRight(source, hasKnownLimit);
  // An excuse that took in much would leave the comparison out without a word.
  assert.ok(sources.filter((source) => parses(source) && hasKnownLimit(source)).length < RUNS / 50);
  assert.ok(sources.some(parses) && !sources.every(parses), "the damaged copies are to be both malformed and accepted");
});

for (const [name, blank] of Object.entries(REPLACED_BLANKERS)) {
  test(`the generated modules tell ${name} from a right blanker`, () => assert.ok(generated().some(({ path, text }) => blank(text) !== blankedByTypescript(path, text))));
}

/** The relative specifiers TypeScript reads in `source`'s imports, re-exports and `import()` calls. */
function specifiersOf({ path, text }: Source): string[] {
  const found: string[] = [];
  const add = (node: ts.Node | undefined): void => {
    if (node !== undefined && ts.isStringLiteral(node) && node.text.startsWith(".")) found.push(node.text);
  };
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) add(node.moduleSpecifier);
    else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) add(node.arguments[0]);
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true));
  return found;
}

/** Runs `use` on a new folder that holds an empty module for each target, and removes the folder. */
function withTargets(use: (folder: string) => void): void {
  const folder = mkdtempSync(join(tmpdir(), "blank-comments-"));
  try {
    for (const target of TARGETS) writeFileSync(join(folder, `${target}.ts`), "");
    use(folder);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

/** How many imports of the generated modules, written into `folder`, `localImports` was asked about and answered as TypeScript does. */
function comparedImports(folder: string): number {
  let found = 0;
  for (const source of generated()) {
    const file = join(folder, source.path);
    writeFileSync(file, source.text);
    const expected = specifiersOf(source).map((specifier) => join(folder, `${specifier}.ts`));
    assert.deepEqual(localImports(file).sort(), expected.sort(), `seed ${SEED}: ${JSON.stringify(source.text)}`);
    found += expected.length;
  }
  return found;
}

test(`localImports names the files TypeScript's imports name, in generated modules (seed ${SEED})`, () => {
  withTargets((folder) => assert.ok(comparedImports(folder) > 0, "no generated module imports anything, so nothing was compared"));
});
