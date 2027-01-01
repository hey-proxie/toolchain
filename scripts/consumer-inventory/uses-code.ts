/** Uses of the toolchain in a TypeScript or JavaScript file, read from its syntax tree (HEY-681). Nothing is run or imported. */
import ts from "typescript";
import type { Use, UseKind } from "./types.ts";
import { CODE_MENTION, NAMED_WORKFLOW, exportName, isTest, lineFinder } from "./text.ts";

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
function verdictLines(path: string, spans: Span[], text: string, lineAt: (offset: number) => number): Found[] {
  if (isTest(path)) return [];
  return spans.filter((span) => /VERDICT[ :\\[]/.test(text.slice(span.start, span.end)))
    .map((span) => ({ kind: "verdict-line", line: lineAt(span.start), subpath: "verdict-reporter" }));
}

/** The literal holding an offset. The spans are in the order they start, and a literal holds no other. */
function spanAt(spans: Span[], offset: number): Span | undefined {
  let [low, high] = [0, spans.length - 1];
  while (low <= high) {
    const middle = (low + high) >> 1;
    if (spans[middle].end <= offset) low = middle + 1;
    else if (spans[middle].start > offset) high = middle - 1;
    else return spans[middle];
  }
  return undefined;
}

export function codeUses(path: string, text: string): Found[] {
  if (!/\/toolchain|VERDICT/.test(text)) return [];
  const spans = stringSpans(path, text);
  const lines = text.split("\n");
  const lineAt = lineFinder(text);
  const found = (offset: number, subpath: string | null, kind: (span: Span, line: string) => UseKind): Found => {
    const line = lineAt(offset);
    const span = spanAt(spans, offset);
    return span ? { kind: kind(span, lines[line - 1]), line, subpath } : { kind: "comment", line, subpath, comment: true };
  };
  const packages = [...text.matchAll(CODE_MENTION)].map((match) => {
    const under = match[1]?.replaceAll("\\", "");
    return found(match.index, exportName(under), (span, line) => kindOf(span, path, line, under));
  });
  const workflows = [...text.matchAll(NAMED_WORKFLOW)].map((match) => found(match.index, match[1], () => (isTest(path) ? "test-asserts-name" : "name-in-code")));
  return [...packages, ...workflows, ...verdictLines(path, spans, text, lineAt)];
}

const calledName = (node: ts.Expression): string | null => {
  if (ts.isCallExpression(node)) return calledName(node.expression);
  return ts.isIdentifier(node) ? node.text : null;
};

/** What a top-level `export default x` or `export const y = x(…)` hands on, by the name it starts from. */
function handedOn(statement: ts.Statement): ts.Expression[] {
  if (ts.isExportAssignment(statement)) return [statement.expression];
  if (!ts.isVariableStatement(statement) || !statement.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword)) return [];
  return statement.declarationList.declarations.flatMap((declaration) => (declaration.initializer ? [declaration.initializer] : []));
}

function toolchainBindings(statements: readonly ts.Statement[]): Set<string> {
  const names = statements.flatMap((statement) => {
    if (!ts.isImportDeclaration(statement) || !/^@[^/]+\/toolchain(\/|$)/.test((statement.moduleSpecifier as ts.StringLiteral).text)) return [];
    const { name, namedBindings } = statement.importClause ?? {};
    const named = namedBindings && ts.isNamedImports(namedBindings) ? namedBindings.elements.map((element) => element.name.text) : [];
    return [...named, ...(name ? [name.text] : [])];
  });
  return new Set(names);
}

/** Whether a module exports what it got from the toolchain, as it is or called: a wrapper that is not a re-export. */
export function passesOn(path: string, text: string): boolean {
  if (!text.includes("/toolchain")) return false;
  const { statements } = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
  const bindings = toolchainBindings(statements);
  return statements.some((statement) => handedOn(statement).some((expression) => bindings.has(calledName(expression) ?? "")));
}
