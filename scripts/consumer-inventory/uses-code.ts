/** Uses of the toolchain in a TypeScript or JavaScript file, read from its syntax tree (HEY-681). Nothing is run or imported. */
import ts from "typescript";
import type { Use, UseKind } from "./types.ts";
import { PACKAGE_MENTION, exportName, isTest, lineAt } from "./text.ts";

export type Found = Pick<Use, "kind" | "line" | "subpath"> & { comment?: boolean };

type Span = { start: number; end: number; role: "import" | "re-export" | "string" };

const isText = (node: ts.Node): boolean =>
  ts.isStringLiteralLike(node) || ts.isRegularExpressionLiteral(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node);

const LOADERS = /^(require|require\.resolve|import\.meta\.resolve|vi\.mock|rs\.mock)$/;

/** What a string literal is to the module system: an import, a re-export, or only text. */
function roleOf(node: ts.Node): Span["role"] {
  const parent = node.parent;
  if (ts.isExportDeclaration(parent)) return "re-export";
  if (ts.isImportDeclaration(parent) || ts.isExternalModuleReference(parent)) return "import";
  if (ts.isLiteralTypeNode(parent) && ts.isImportTypeNode(parent.parent)) return "import";
  if (!ts.isCallExpression(parent) || parent.arguments[0] !== node) return "string";
  const callee = parent.expression;
  return callee.kind === ts.SyntaxKind.ImportKeyword || LOADERS.test(callee.getText()) ? "import" : "string";
}

export function stringSpans(path: string, text: string): Span[] {
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
  const spans: Span[] = [];
  const visit = (node: ts.Node): void => {
    if (isText(node)) spans.push({ start: node.getStart(source), end: node.getEnd(), role: roleOf(node) });
    ts.forEachChild(node, visit);
  };
  visit(source);
  return spans;
}

function textKind(path: string, line: string, under: string | undefined): UseKind {
  if (under?.startsWith("/dist")) return "dist-path";
  if (/\bnpx\b/.test(line)) return "npx";
  if (isTest(path)) return "test-asserts-name";
  return under ? "subpath" : "name-in-code";
}

function kindOf(span: Span, path: string, line: string, under: string | undefined): UseKind {
  if (span.role === "string") return textKind(path, line, under);
  return under?.startsWith("/dist") ? "dist-path" : span.role;
}

/** A line that reads the verdict a run printed. Only asked of a repository that uses the toolchain. */
function verdictLines(path: string, text: string, spans: Span[]): Found[] {
  if (isTest(path)) return [];
  return spans.filter((span) => /VERDICT[ :\\[]/.test(text.slice(span.start, span.end)))
    .map((span) => ({ kind: "verdict-line", line: lineAt(text, span.start), subpath: "verdict-reporter" }));
}

export function codeUses(path: string, text: string): Found[] {
  if (!/\/toolchain|VERDICT/.test(text)) return [];
  const spans = stringSpans(path, text);
  const lines = text.split("\n");
  const mentions = [...text.matchAll(PACKAGE_MENTION)].map((match): Found => {
    const line = lineAt(text, match.index);
    const span = spans.find((candidate) => candidate.start <= match.index && match.index < candidate.end);
    if (!span) return { kind: "comment", line, subpath: exportName(match[1]), comment: true };
    return { kind: kindOf(span, path, lines[line - 1], match[1]), line, subpath: exportName(match[1]) };
  });
  return [...mentions, ...verdictLines(path, text, spans)];
}
