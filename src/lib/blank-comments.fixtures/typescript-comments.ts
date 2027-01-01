/** TypeScript's parser as the judge of which characters of a text are comments, and two blankers it must find wrong. Tests only: `blank-comments.ts` runs before an install. */
import ts from "typescript";

/** `text`, read as the file at `path`, with each comment TypeScript finds turned to spaces and its line breaks kept. */
export function blankedByTypescript(path: string, text: string): string {
  const characters = text.split("");
  for (const { pos, end } of commentRanges(path, text)) characters.fill(" ", pos, end);
  return characters.map((character, at) => (/[\r\n]/.test(text[at]) ? text[at] : character)).join("");
}

/**
 * Every comment TypeScript finds in the `text` of the file at `path`: the ones before and after each token. Nothing is asked for where a JSX element's text begins: a `//` or a `/*`
 * there is text, and `getLeadingCommentRanges` does not know where it is asked, so it would read on into the code after it.
 */
export function commentRanges(path: string, text: string): ts.CommentRange[] {
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
  const ranges = new Map<number, ts.CommentRange>();
  const jsxTexts = jsxTextStarts(source);
  const visit = (node: ts.Node): void => {
    for (const range of jsxTexts.has(node.pos) ? [] : commentsAt(text, node.pos)) ranges.set(range.pos, range);
    if (!isJsDoc(node)) node.getChildren(source).forEach(visit);
  };
  visit(source);
  return [...ranges.values()];
}

/** Where each JSX element's text begins in `source`. */
function jsxTextStarts(source: ts.SourceFile): Set<number> {
  const starts = new Set<number>();
  const visit = (node: ts.Node): void => {
    if (node.kind === ts.SyntaxKind.JsxText) starts.add(node.pos);
    ts.forEachChild(node, visit);
  };
  visit(source);
  return starts;
}

function commentsAt(text: string, pos: number): ts.CommentRange[] {
  return [...(ts.getTrailingCommentRanges(text, pos) ?? []), ...(ts.getLeadingCommentRanges(text, pos) ?? [])];
}

/** Whether `node` is a JSDoc node: it is comment already, so its insides are not asked about. */
function isJsDoc(node: ts.Node): boolean {
  return node.kind >= ts.SyntaxKind.FirstJSDocNode && node.kind <= ts.SyntaxKind.LastJSDocNode;
}

const spaces = (text: string): string => text.replace(/[^\n]+/g, (run) => " ".repeat(run.length));

/** The two blankers `blankComments` replaced, kept to show the judge tells a wrong blanker from a right one. */
export const REPLACED_BLANKERS = {
  "the copy's stripComments": (text: string) => text.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, spaces),
  "the import graph's STRING_OR_COMMENT": (text: string) =>
    text.replace(/("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`)|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, (match, literal: string | undefined) => literal ?? spaces(match)),
};
