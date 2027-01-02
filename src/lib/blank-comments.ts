/**
 * TAKEN FROM agent-org's `src/lib/blank-comments.ts` (HEY-81, HEY-88, HEY-99; A11-615). Its copy there is the tick's own, which runs before any install.
 *
 * module: comments blanked to spaces by a scanner that reads strings, template literals and regex literals (HEY-81)
 *
 * A `/*` or a `//` inside a literal is not a comment. A stripper that cannot tell blanks the code after it, and a guard that reads through it passes on a file it never fully read: one string
 * holding `/*` blanked 190 lines of a test. A regex that skips strings only fails the other way round: a backtick inside a regex literal opens a template literal that was never written, and
 * every real comment up to the next backtick stays. So the previous token decides whether a `/` begins a regex literal: the rule of `@example-org/toolchain/lib/source-text`'s tokenizer, with TypeScript's `!`, JSX's `</`, the `)` of a control statement's head and a block's `}` read as well.
 *
 * WHY `local-import-closure.ts` READS THROUGH THIS MODULE (A11-615): its `localImports` and `importedNamesFor` blanked comments with `stripComments`, one regex that cannot tell a string from code. A `/*` inside a string
 * (`const glob = "agent/*";`) opened a "comment" that ran to the next real block-comment closer, so every import between them was blanked and the walk reported a closure that was too small. `stripComments` keeps its regex and its export:
 * other repositories carry copies of it that are compared by behaviour, so changing it is separate work.
 *
 * WHY NOT `source-text`'s `stripComments`: it removes a block comment's newlines, and callers here read an offset in the result as a line number in the file.
 *
 * JSX IS READ WHEN THE CALLER SAYS THE FILE IS `.tsx` OR `.jsx` (`jsx`, HEY-99): there a quote, a backtick or a `//` in an element's text is text. The text cannot say which file it is from:
 * `<T>(x) => x` and `<any>x` are no elements in a `.ts` file, and TypeScript decides by the extension too.
 *
 * NO IMPORTS: the readers of this module run on a host before any install.
 */

const KEYWORDS_EXPECTING_A_VALUE = new Set(["return", "typeof", "instanceof", "in", "of", "new", "delete", "void", "case", "do", "else", "yield", "await", "throw", "default", "extends"]);
const KEYWORDS_WITH_A_HEAD = new Set(["if", "while", "for", "with"]);
const ENDS_AN_OPERAND = /[$\p{ID_Continue})\]}'"`]$/u;
/** The token a regex literal, a postfix operator or a property name leaves behind: a `/` after it divides. */
const OPERAND = ")";
/** The token the `)` of a control statement's head leaves behind: a statement starts there, so a `/` after it opens a regex literal. */
const STATEMENT_START = ";";
const BRACE_DEPTH_CHANGE: Readonly<Record<string, number>> = { "{": 1, "}": -1 };
/** Braces no longer than this are read again, not remembered in `closes`: that costs a constant, where an entry for each would cost a large file its memory. */
const LONGEST_BRACES_READ_AGAIN = 64;
/** No depth, and no head: more than either can be, as no string is this long. It is a small integer, which V8 keeps in an object without allocating, as it does not keep Infinity. */
const NOWHERE = 2 ** 29;

const endOfWord = readerOf(/[#$\p{ID_Continue}\u200c\u200d]+/uy);
const endOfLine = readerOf(/[^\n\r\u2028\u2029]*/y);
/** An attribute's value in a JSX tag: it may span lines and has no escapes. One with no closing quote takes the rest of the text, and so leaves its tag unclosed. */
const endOfAttributeString = readerOf(/"[^"]*"?|'[^']*'?/y);
/** The text between the tags and braces of a JSX element. TypeScript refuses a `>` or a `}` there (TS1382, TS1381), so neither is read. */
const endOfJsxText = readerOf(/[^<{}>]*/y);
/** A tag's `<` or `</`, up to the name it gives. */
const endOfTagStart = readerOf(/<\/?\s*/y);
/** The name a JSX tag gives. A fragment's gives none. */
const endOfTagName = readerOf(/[$\p{ID_Continue}.:-]*/uy);
/** A `<` that opens a JSX element or fragment, not the second of `<<`, nor the `<T,`, `<T =` or `<T extends U` of a generic arrow function, which TypeScript reads as one in a `.tsx` file. */
const endOfElementOpener = readerOf(/(?<!<)<(?!\s*(?:const\s+)?[$\p{ID_Continue}]+(?:\s*[,=]|\s+extends(?![$\p{ID_Continue}-])(?!\s*[=>/])))(?=\s*[$_\p{ID_Start}>])/uy);
/** A quoted string; one with no closing quote ends at its line. */
const endOfString = readerOf(/"[^"\\\n\r]*(?:\\(?:\r\n|[\s\S])[^"\\\n\r]*)*"?|'[^'\\\n\r]*(?:\\(?:\r\n|[\s\S])[^'\\\n\r]*)*'?/y);
/** The text of a template literal, up to its closing backtick or its next `${`. */
const endOfTemplateText = readerOf(/[^`\\$]*(?:(?:\\[\s\S]|\$(?!\{))[^`\\$]*)*/y);
const endOfRegexLiteral = readerOf(/\/(?:\\.|\[(?:\\.|[^\]\\\n\r])*\]|[^\\/[\n\r])+\/[a-z]*/y);
/** As far as a regex literal can reach: U+2028 and U+2029 may stand in one, though not behind a `\`. */
const endOfRegexLine = readerOf(/[^\n\r]*/y);
/** A `\` and the character it escapes, as a regex literal may hold them. */
const endOfRegexEscape = readerOf(/\\./y);

/**
 * `parentheses` holds each `(` still open. `notElements` holds each `<` found to start no JSX element: every `<` of an
 * element attempt that failed while its element was still open goes in, so each `<` is tried at most once as the start of an element that fails (A11-690). `noCloserFrom` is the index
 * from which a search for a block comment's closer found none, so a later `/*` does not search to the end of the text again.
 *
 * `runsOut` holds the index of each `{` and each `<` from which reading is known to reach the end of the text without closing it (HEY-257): the `{` of a JSX frame of code, and each `<`
 * that type arguments left open. A later reading of one, while an element is open (`openElements`), goes straight to the end of the text: that element fails, as it would have after
 * reading the text, and drops what it read. Outside an element the comments up to the end count, so they are read. What follows a `{` or a `<` does not depend on the token before it,
 * but it can on the `(` open around it: the `)` that closes a control statement's head makes a following `/` a regex literal. So each index is kept with whether its reading is independent of them
 * (HEY-269): no `(` that was open where it began was closed with a `)` that may decide the next token (HEY-307), and it skipped nothing that may have. An independent one is skipped anywhere;
 * a dependent one is recorded and skipped only where no head is open. `skippedDependent` says the element being read has skipped a dependent one, so nothing recorded from then on in it is independent.
 *
 * `closes` holds what `runsOut` cannot: for a `{`, not soon closed, whose JSX frame of code read its `}`, the index after that `}`, the comments between (HEY-270) and what reading them did
 * to the parentheses around them: how many of those `(` it closed, and which of its own it left open (HEY-309). A later reading of that `{` does the same and goes straight there. Braces
 * that closed a `(` from around them with a `)` that may decide the next token are not held: reading them depends on whether that `(` opens a head. Elements closed by the wrong name,
 * nested in braces, would otherwise be read once for each level. Held braces keep their own copy of what they left open, so that no `(` around them stays in memory, and all the copies together
 * have no more entries than the text has characters (`entriesLeft`): where each level reads the same `(` again, a copy for each would grow with the square of the text.
 */
type Scan = {
  readonly text: string;
  readonly comments: Comments;
  parentheses: Parentheses;
  openElements: number;
  readonly notElements: Set<number>;
  readonly runsOut: Map<number, boolean>;
  readonly closes: Map<number, Closed>;
  entriesLeft: number;
  skippedDependent: boolean;
  noCloserFrom: number;
  regexBodies: RegexBodies | null;
};
/** For each index of one line from `from` on: 1 where a regex literal's body read from there reaches its closing `/`. */
type RegexBodies = Readonly<{ from: number; closes: Uint8Array }>;
type Comment = [start: number, end: number];
/** The comments found, in the order of the text. Those of braces that are remembered are one entry, so that no level of nesting copies them again. */
type Comments = (Comment | Comments)[];
/** Braces that closed: the index after their `}`, the comments between, how many `(` from around them they closed, and the `(` that they left open. */
type Closed = Readonly<{ end: number; comments: Comments; closed: number; opened: OpenParentheses }>;
/**
 * The parentheses of one element, or of the whole text outside any: the `(` still open and how many more `(` than `)` were read (`depth`, below 0 where a `)` meets no `(`). Since the current
 * `{` or `<` of an `Opener` began, `lowest` is the lowest `depth` reached, and `lowestDecided` the lowest reached by a `)` that may decide the token after it (HEY-307), else `NOWHERE`.
 */
type Parentheses = { open: OpenParentheses; depth: number; lowest: number; lowestDecided: number };
/**
 * The `(` still open, the innermost first, never changed once made: remembered braces share it. `size` says how many there are, `toHead` how many are inside the innermost one that opens
 * the head of a control statement (`NOWHERE` or more where none does).
 */
type OpenParentheses = NoParenthesis | OneParenthesis | SeveralParentheses;
type NoParenthesis = Readonly<{ kind: "none"; size: 0; toHead: number }>;
type OneParenthesis = Readonly<{ kind: "one"; size: number; toHead: number; opensHead: boolean; outer: OpenParentheses }>;
/** The innermost `count` of `top`, inside them `onto`: the `(` that remembered braces left open are placed in one step, however many they are. */
type SeveralParentheses = Readonly<{ kind: "several"; size: number; toHead: number; top: OneParenthesis | SeveralParentheses; count: number; onto: OpenParentheses }>;
const NO_PARENTHESIS: NoParenthesis = { kind: "none", size: 0, toHead: NOWHERE };
/** A `{` or `<` that may be recorded in `runsOut`, or a `{` in `closes`: its index, whether a head was open there, the depth there, and the marks of the opener around it. */
type Opener = Readonly<{ at: number; inHead: boolean; depth: number; outerLowest: number; outerLowestDecided: number }>;
/** Where the next token starts, and the last token that was not space or a comment. */
type Step = Readonly<{ end: number; previous: string }>;
/**
 * The elements open somewhere in a JSX element, the innermost first, each with the index of its `<`. `clean` says no `(` was open in the attempt when its tag was read: only then does an attempt
 * that starts at its `<`, with no `(` open, read what follows as this one did.
 */
type Open = Readonly<{ name: string; outer: Open; at: number; clean: boolean }> | null;

/**
 * THE SCAN IS ONE LOOP OVER A STACK OF FRAMES, NEVER A RECURSION (A11-690): a `${` or a `<a>{` 20,000 deep costs memory, not stack, and used to throw a RangeError at 3,000 to 5,000. Where a reader
 * once called another, the loop pushes a frame; where it returned, the frame is popped and its end index goes to the frame beneath. A frame that is not on top waits for what it pushed.
 * - `code`: code read token by token, from the start of the text, from a `${` or from the `{` of a JSX element. It ends below `lowestDepth` braces, or at the end of the text.
 *   With `types` set it reads the type arguments of a tag instead: no element in it, and it ends where every `<` it opened is closed.
 * - `template`: a template literal, up to its closing backtick; each `${…}` in it is a `code` frame.
 * - `element`: a JSX element, from its `<` until nothing is open. If it fails, what it recorded is undone and its own `<` is its result.
 * - `tag`: one opening, closing or self-closing tag of an element.
 */
type CodeFrame = {
  readonly kind: "code";
  readonly jsx: boolean;
  readonly types: boolean;
  readonly lowestDepth: number;
  depth: number;
  /** The `<` a frame of type arguments has open, the innermost last. */
  readonly open: Opener[];
  /** The `{` this frame records, where it began at one: in `runsOut` if the text ends before its `}`, else in `closes`. */
  brace: Opener | null;
  /** How many comments were found before `brace`, where it is set. */
  commentsMark: number;
  started: boolean;
  end: number;
  previous: string;
  /** What this frame waits for from the frame above: a template, or an element read where an expression may start (its `<` is `waitingAt`). */
  waitingFor: "template" | "element" | null;
  waitingAt: number;
};
type TemplateFrame = { readonly kind: "template"; readonly jsx: boolean; end: number };
type ElementFrame = {
  readonly kind: "element";
  readonly at: number;
  readonly commentsMark: number;
  readonly savedParentheses: Parentheses;
  readonly savedSkippedDependent: boolean;
  open: Open;
  end: number;
};
type TagFrame = { readonly kind: "tag"; readonly at: number; end: number; previous: string; waitingFor: "braces" | "types" | "value" | null };
type Frame = CodeFrame | TemplateFrame | ElementFrame | TagFrame;

/** The last text blanked, with its answer. A walk asks for one file's imports and then for the names each binds, so one text arrives several times in a row (HEY-88). */
let lastBlanking = { text: "", jsx: false, blanked: "" };

/** Whether the file at `path` is one TypeScript reads JSX in, by its extension: what `jsx` asks of a caller that has a path. */
export function isJsxFile(path: string): boolean {
  return /\.[jt]sx$/.test(path);
}

/**
 * `text` with each comment turned to spaces and its line breaks kept, so every offset and line number is the file's own. A `#!` line is left as written.
 * `jsx` says that `text` is a `.tsx` or `.jsx` file's.
 */
export function blankComments(text: string, { jsx = false }: Readonly<{ jsx?: boolean }> = {}): string {
  if (text !== lastBlanking.text || jsx !== lastBlanking.jsx) lastBlanking = { text, jsx, blanked: scanAndBlank(text, { jsx }) };
  return lastBlanking.blanked;
}

function scanAndBlank(text: string, { jsx }: { jsx: boolean }): string {
  const scan: Scan = { text, comments: [], parentheses: noParentheses(), openElements: 0, notElements: new Set(), runsOut: new Map(), closes: new Map(), entriesLeft: text.length, skippedDependent: false, noCloserFrom: Infinity, regexBodies: null };
  const stack: Frame[] = [codeFrame({ from: text.startsWith("#!") ? endOfLine(text, 0) : 0, jsx, lowestDepth: -Infinity })];
  while (stack.length > 0) advance(scan, stack, stack[stack.length - 1]);
  return blankRanges(scan);
}

/** The `text` of a scan with each of its `comments` blanked. */
function blankRanges({ text, comments: found }: Scan): string {
  const comments = flatten(found);
  const before = comments.map(([start], index) => text.slice(comments[index - 1]?.[1] ?? 0, start) + spacesFor(text.slice(...comments[index])));
  return before.join("") + text.slice(comments.at(-1)?.[1] ?? 0);
}

/** `comments` as one list. It keeps its own stack, as braces may be remembered 30,000 deep. */
function flatten(comments: Comments): Comment[] {
  const flat: Comment[] = [];
  const pending = [...comments].reverse();
  for (let entry = pending.pop(); entry !== undefined; entry = pending.pop()) {
    if (isComment(entry)) flat.push(entry);
    else for (let index = entry.length - 1; index >= 0; index--) pending.push(entry[index]);
  }
  return flat;
}

function isComment(entry: Comment | Comments): entry is Comment {
  return typeof entry[0] === "number";
}

function spacesFor(comment: string): string {
  return comment.replace(/[^\n\r\u2028\u2029]+/g, (run) => " ".repeat(run.length));
}

/** A frame reading code from `from`: until the braces open since then fall below `lowestDepth`, or, as `types`, until the `<` at `from` is closed. */
function codeFrame({ from, jsx, lowestDepth, types = false }: { from: number; jsx: boolean; lowestDepth: number; types?: boolean }): CodeFrame {
  return { kind: "code", jsx, types, lowestDepth, depth: 0, open: [], brace: null, commentsMark: 0, started: false, end: from, previous: "", waitingFor: null, waitingAt: 0 };
}

/** The next piece of work of `frame`, the one on top of `stack`. */
function advance(scan: Scan, stack: Frame[], frame: Frame): void {
  if (frame.kind === "code") advanceCode(scan, stack, frame);
  else if (frame.kind === "template") advanceTemplate(scan, stack, frame);
  else if (frame.kind === "element") advanceElement(scan, stack, frame);
  else advanceTag(scan, stack, frame);
}

/** Ends the frame on top of `stack`, and gives the frame beneath it `end`, the index after what the frame read. */
function returnFrom(scan: Scan, stack: Frame[], end: number): void {
  stack.pop();
  const waiting = stack[stack.length - 1];
  if (waiting === undefined) return;
  if (waiting.kind === "code") resumeCode(scan, waiting, end);
  else if (waiting.kind === "template") waiting.end = endOfTemplateText(scan.text, end);
  else if (waiting.kind === "element") waiting.end = end;
  else resumeTag(scan, waiting, end);
}

/** The code of `frame` goes on after the template, or the element, that its token began. An element that is none is read as the punctuator it begins with. */
function resumeCode(scan: Scan, frame: CodeFrame, end: number): void {
  if (frame.waitingFor === "template") moveTo(frame, { end, previous: "`" });
  else moveTo(frame, end > frame.waitingAt ? { end, previous: OPERAND } : readWordOrPunctuator(scan.text, frame.waitingAt, frame.previous));
  frame.waitingFor = null;
}

/** The tag of `frame` goes on after the braces, the type arguments or the element as an attribute's value that it began. An element that is none ends the tag, and so the element. */
function resumeTag(scan: Scan, frame: TagFrame, end: number): void {
  if (frame.waitingFor === "braces") moveTo(frame, { end, previous: "}" });
  else if (frame.waitingFor === "types") moveTo(frame, { end, previous: ">" });
  else moveTo(frame, { end: end > frame.end ? end : scan.text.length, previous: ">" });
  frame.waitingFor = null;
}

function moveTo(frame: CodeFrame | TagFrame, { end, previous }: Step): void {
  frame.end = end;
  frame.previous = previous;
}

/** Reads one token of `frame`, or ends it. */
function advanceCode(scan: Scan, stack: Frame[], frame: CodeFrame): void {
  if (frame.types) advanceTypes(scan, stack, frame);
  else advanceStatements(scan, stack, frame);
}

/** Reads one token of the type arguments of `frame`, or ends it: when every `<` it opened is closed, or at the end of the text, which each `<` still open then runs out to. */
function advanceTypes(scan: Scan, stack: Frame[], frame: CodeFrame): void {
  const { text } = scan;
  const at = frame.end;
  if (frame.started && !(frame.open.length > 0 && at < text.length)) {
    for (let angle = frame.open.pop(); angle !== undefined; angle = frame.open.pop()) {
      recordRunsOut(scan, angle);
      leaveOpener(scan, angle);
    }
    return returnFrom(scan, stack, at);
  }
  frame.started = true;
  if (text[at] === "<" && skipsFrom(scan, at)) frame.end = text.length;
  else {
    trackAngle(scan, frame, at);
    readToken(scan, stack, frame);
  }
}

/**
 * Reads one token of `frame`'s code, or ends it: below `lowestDepth` braces or at the end of the text, where the `}` that takes the braces open since the frame began
 * below `lowestDepth` (at 0, the one closing a template's `${`) is read first.
 */
function advanceStatements(scan: Scan, stack: Frame[], frame: CodeFrame): void {
  const { text } = scan;
  if (!frame.started) startBraces(scan, frame);
  const at = frame.end;
  const unclosed = frame.depth >= frame.lowestDepth;
  if (!(unclosed && at < text.length)) {
    if (frame.brace !== null) {
      if (unclosed) recordRunsOut(scan, frame.brace);
      else recordCloses(scan, frame, frame.brace);
      leaveOpener(scan, frame.brace);
    }
    return returnFrom(scan, stack, at);
  }
  if (frame.jsx && text[at] === "{" && skipsBraces(scan, frame, at)) return;
  frame.depth += BRACE_DEPTH_CHANGE[text[at]] ?? 0;
  readToken(scan, stack, frame);
}

/** Whether the braces that open at `at`, inside `frame`'s code, are skipped: to where they are known to close, or to the end of the text where they run out. */
function skipsBraces(scan: Scan, frame: CodeFrame, at: number): boolean {
  const closed = scan.closes.get(at);
  if (closed !== undefined) moveTo(frame, { end: takeClosed(scan, closed), previous: "}" });
  else if (skipsFrom(scan, at)) frame.end = scan.text.length;
  else return false;
  return true;
}

/** Begins `frame`'s code. A JSX frame that began at a `{` (every one but the whole text's) records it, or goes straight to where that `{` is known to close, or to run out. */
function startBraces(scan: Scan, frame: CodeFrame): void {
  frame.started = true;
  if (!frame.jsx || frame.lowestDepth !== 0) return;
  const brace = frame.end - 1;
  const closed = scan.closes.get(brace);
  if (closed !== undefined) {
    frame.end = takeClosed(scan, closed);
    // The frame ends at once, and `brace` stays null: there is nothing left to record.
    frame.depth = frame.lowestDepth - 1;
    return;
  }
  frame.brace = enterOpener(scan, brace);
  frame.commentsMark = scan.comments.length;
  if (skipsFrom(scan, brace)) frame.end = scan.text.length;
}

/**
 * Records where the braces of `frame`, which began at `opener`, close, and what they did to the parentheses, unless they are short, a `)` that closed a `(` around them may decide the
 * next token, or what they left open is more than `scan` may still keep.
 */
function recordCloses(scan: Scan, frame: CodeFrame, { at, depth }: Opener): void {
  const { parentheses } = scan;
  if (frame.end - at <= LONGEST_BRACES_READ_AGAIN || parentheses.lowestDecided !== NOWHERE) return;
  const opened = keptCopy(scan, parentheses.open, parentheses.depth - parentheses.lowest);
  if (opened === null) return;
  const comments = scan.comments.splice(frame.commentsMark);
  scan.closes.set(at, { end: frame.end, comments, closed: depth - parentheses.lowest, opened });
  addComments(scan, comments);
}

/** Does to `scan` what reading the braces did, and returns the index after their `}`. */
function takeClosed(scan: Scan, { end, comments, closed, opened }: Closed): number {
  addComments(scan, comments);
  const { parentheses } = scan;
  for (let left = closed; left > 0 && parentheses.open.kind !== "none"; left--) parentheses.open = innermost(parentheses.open).outer;
  lowerDepth(parentheses, closed);
  parentheses.open = placed(opened, opened.size, parentheses.open);
  parentheses.depth += opened.size;
  return end;
}

/** Adds the comments of remembered braces to those `scan` found, as one entry. */
function addComments(scan: Scan, comments: Comments): void {
  if (comments.length > 0) scan.comments.push(comments);
}

/**
 * A copy of the innermost `count` of `open` that holds none of those around them, or null where it would take more entries than `scan` may still keep. A placed group is one entry,
 * however many `(` it has.
 */
function keptCopy(scan: Scan, open: OpenParentheses, count: number): OpenParentheses | null {
  const entries: [entry: OneParenthesis | SeveralParentheses, taken: number][] = [];
  let entry = open;
  for (let left = count; left > 0 && entry.kind !== "none"; entry = entry.kind === "one" ? entry.outer : entry.onto) {
    // An entry that was walked over counts even where no copy is made, so that all the walks together stay linear too.
    if (scan.entriesLeft === 0) return null;
    scan.entriesLeft -= 1;
    const taken = entry.kind === "one" ? 1 : Math.min(entry.count, left);
    entries.push([entry, taken]);
    left -= taken;
  }
  return entries.reduceRight<OpenParentheses>((onto, [kept, taken]) => (kept.kind === "one" ? pushed(onto, kept.opensHead) : placed(kept.top, taken, onto)), NO_PARENTHESIS);
}

/** `open` with one more `(` inside it, which `opensHead` says opens the head of a control statement. */
function pushed(open: OpenParentheses, opensHead: boolean): OneParenthesis {
  return { kind: "one", size: open.size + 1, toHead: opensHead ? 0 : open.toHead + 1, opensHead, outer: open };
}

/** The innermost `count` of `top`, open inside `onto`. */
function placed(top: OpenParentheses, count: number, onto: OpenParentheses): OpenParentheses {
  if (count === 0 || top.kind === "none") return onto;
  if (count === top.size && onto.kind === "none") return top;
  return { kind: "several", size: count + onto.size, toHead: top.toHead < count ? top.toHead : count + onto.toHead, top, count, onto };
}

/** The innermost `(` of `open`, and those around it. It unfolds placed groups in a loop, as they may be nested 30,000 deep. */
function innermost(open: OneParenthesis | SeveralParentheses): Pick<OneParenthesis, "opensHead" | "outer"> {
  let group = open;
  while (group.kind === "several") {
    const { top, count, onto }: SeveralParentheses = group;
    if (top.kind === "one") return { opensHead: top.opensHead, outer: placed(top.outer, count - 1, onto) };
    group = placed(top.top, Math.min(top.count, count), placed(top.onto, Math.max(count - top.count, 0), onto)) as OneParenthesis | SeveralParentheses;
  }
  return group;
}

/** Whether reading from the `{` or `<` at `at` in `scan` is left out: it is known to run out here, and an element is open that therefore fails. A skip of a dependent reading is noted. */
function skipsFrom(scan: Scan, at: number): boolean {
  const independent = scan.runsOut.get(at);
  if (scan.openElements === 0 || independent === undefined || (!independent && inHead(scan.parentheses))) return false;
  if (!independent) scan.skippedDependent = true;
  return true;
}

/** Records that reading from `opener` reached the end of the text: as independent where it can be, else as dependent where no head was open. An independent record stays one. */
function recordRunsOut(scan: Scan, { at, inHead: openedInHead }: Opener): void {
  if (scan.parentheses.lowestDecided === NOWHERE && !scan.skippedDependent) scan.runsOut.set(at, true);
  else if (!openedInHead && !scan.runsOut.has(at)) scan.runsOut.set(at, false);
}

function noParentheses(): Parentheses {
  return { open: NO_PARENTHESIS, depth: 0, lowest: 0, lowestDecided: NOWHERE };
}

/** Whether a `(` still open opens the head of a control statement. */
function inHead({ open }: Parentheses): boolean {
  return open.toHead < NOWHERE;
}

/** Starts the marks of the `{` or `<` at `at` in `scan`, keeping those of the opener around it. */
function enterOpener({ parentheses }: Scan, at: number): Opener {
  const { depth, lowest: outerLowest, lowestDecided: outerLowestDecided } = parentheses;
  const opener = { at, inHead: inHead(parentheses), depth, outerLowest, outerLowestDecided };
  parentheses.lowest = depth;
  parentheses.lowestDecided = NOWHERE;
  return opener;
}

/** Gives the opener around this one its marks back, with what was read in between. */
function leaveOpener({ parentheses }: Scan, { outerLowest, outerLowestDecided }: Opener): void {
  // A `(` that was opened inside the outer opener too says nothing about what is around that one.
  if (parentheses.lowestDecided >= outerLowest) parentheses.lowestDecided = NOWHERE;
  parentheses.lowestDecided = Math.min(parentheses.lowestDecided, outerLowestDecided);
  parentheses.lowest = Math.min(parentheses.lowest, outerLowest);
}

/** The step over the token of `scan` that starts where `frame` ended, given the token before it (`frame.previous`). A template, or an element, is pushed as a frame. */
function readToken(scan: Scan, stack: Frame[], frame: CodeFrame): void {
  const { text } = scan;
  const { end: at, previous } = frame;
  const char = text[at];
  if (/\s/.test(char)) frame.end = at + 1;
  else if (char === "/") moveTo(frame, readSlash(scan, at, previous));
  else if (char === "\"" || char === "'") moveTo(frame, { end: endOfString(text, at), previous: char });
  else if (char === "`") pushTemplate(scan, stack, frame, at);
  else if (char === "(" || char === ")") moveTo(frame, readParenthesis(scan, at, previous));
  else if (char === "<" && frame.jsx) readAngle(scan, stack, frame, at);
  else moveTo(frame, readWordOrPunctuator(text, at, previous));
}

/** Pushes the template literal at `at`, which `frame` waits for. */
function pushTemplate(scan: Scan, stack: Frame[], frame: CodeFrame, at: number): void {
  frame.waitingFor = "template";
  stack.push({ kind: "template", jsx: frame.jsx, end: endOfTemplateText(scan.text, at + 1) });
}

/** The next piece of the template literal of `frame`: the code of its next `${…}`, which is pushed, or its end at the closing backtick. */
function advanceTemplate(scan: Scan, stack: Frame[], frame: TemplateFrame): void {
  if (scan.text.startsWith("${", frame.end)) stack.push(codeFrame({ from: frame.end + 2, jsx: frame.jsx, lowestDepth: 0 }));
  else returnFrom(scan, stack, Math.min(frame.end + 1, scan.text.length));
}

/** The step over the parenthesis at `at` in `scan`, after the token `previous`. */
function readParenthesis(scan: Scan, at: number, previous: string): Step {
  const { parentheses } = scan;
  const { open } = parentheses;
  if (scan.text[at] === ")") {
    const closed = open.kind === "none" ? null : innermost(open);
    parentheses.open = closed?.outer ?? NO_PARENTHESIS;
    if (lowerDepth(parentheses, 1) && mayDecideNextToken(scan, at + 1)) parentheses.lowestDecided = parentheses.depth;
    return { end: at + 1, previous: closed?.opensHead ? STATEMENT_START : ")" };
  }
  const opensHead = KEYWORDS_WITH_A_HEAD.has(previous);
  parentheses.open = pushed(open, opensHead);
  parentheses.depth += 1;
  return { end: at + 1, previous: "(" };
}

/** Lowers the depth of `parentheses` by `by`, and says whether that is lower than it has been since the current opener began. */
function lowerDepth(parentheses: Parentheses, by: number): boolean {
  parentheses.depth -= by;
  if (parentheses.depth >= parentheses.lowest) return false;
  parentheses.lowest = parentheses.depth;
  return true;
}

/**
 * Whether the token after a `)`, at `from` or past space and comments, may read differently after a control statement's head than after another `)`: only what `endsAnOperand` is asked for,
 * a `/`, a `!` or a `<` that may open an element.
 */
function mayDecideNextToken(scan: Scan, from: number): boolean {
  let at = from;
  for (let next = afterSpaceOrComment(scan, at); next > at; next = afterSpaceOrComment(scan, at)) at = next;
  const char = scan.text[at];
  return char === "/" || char === "!" || (char === "<" && endOfElementOpener(scan.text, at) > at);
}

/** The index after the space character or the comment at `at` in `scan`, or `at` itself where there is neither. */
function afterSpaceOrComment(scan: Scan, at: number): number {
  const char = scan.text[at] ?? "";
  if (/\s/.test(char)) return at + 1;
  return char === "/" ? endOfComment(scan, at) : at;
}

/**
 * The `/` at `at` in `scan`, after the token `previous`: a comment, which is recorded, a regex literal, or a division sign.
 */
function readSlash(scan: Scan, at: number, previous: string): Step {
  const { text } = scan;
  const commentEnd = endOfComment(scan, at);
  if (commentEnd > at) return { end: record(scan, [at, commentEnd]), previous };
  const end = mayBeginRegex(text, at, previous) ? endOfRegex(scan, at) : at;
  return end > at ? { end, previous: OPERAND } : { end: at + 1, previous: "/" };
}

/**
 * The index after the comment that starts at `at` in `scan`, or `at` itself where none does. A `/*` with no closer starts none: in a file that compiles it is the inside of
 * something read wrongly (a regex taken for a division, JSX text), and blanking from it would hide the rest of the file. That none follows is remembered, so the next `/*` does not search again.
 */
function endOfComment(scan: Scan, at: number): number {
  const { text } = scan;
  if (text[at + 1] === "/") return endOfLine(text, at);
  if (text[at + 1] !== "*" || at + 2 >= scan.noCloserFrom) return at;
  const closer = text.indexOf("*/", at + 2);
  if (closer === -1) scan.noCloserFrom = at + 2;
  return closer === -1 ? at : closer + 2;
}

/** Adds `comment` to those `scan` found, and returns the index after it. */
function record(scan: Scan, comment: Comment): number {
  scan.comments.push(comment);
  return comment[1];
}

/**
 * `endOfRegexLiteral` at the `/` at `at` in `scan`. An attempt that fails may have read to the end of its line, and each later `/` there would do so again (HEY-686): after the first
 * failure the whole line is worked out once, and an attempt that cannot close is not made. The whole of it: a failed element is read again from further back.
 */
function endOfRegex(scan: Scan, at: number): number {
  const { text, regexBodies } = scan;
  const known = regexBodies !== null && at >= regexBodies.from && at < regexBodies.from + regexBodies.closes.length;
  if (known && !regexBodies.closes[at + 1 - regexBodies.from]) return at;
  const end = endOfRegexLiteral(text, at);
  if (end === at && !known) scan.regexBodies = regexBodiesFrom(text, startOfRegexLine(text, at));
  return end;
}

/** Where the line of `at` begins, as far back as a regex literal at `at` or before it can stand. It reads back no further than that. */
function startOfRegexLine(text: string, at: number): number {
  let from = at;
  while (from > 0 && text[from - 1] !== "\n" && text[from - 1] !== "\r") from--;
  return from;
}

/**
 * The `RegexBodies` of the line of `text` from `from`, worked out from its end backwards, as `endOfRegexLiteral` reads it: each character begins one thing only, so what follows from an
 * index is what follows from the index after that thing. `inClass` is the same answer for an index inside a `[…]`, at the next index and the one after it.
 */
function regexBodiesFrom(text: string, from: number): RegexBodies {
  const closes = new Uint8Array(endOfRegexLine(text, from) - from);
  let inClass = 0;
  let inClassAfter = 0;
  for (let index = closes.length - 1; index >= 0; index--) {
    const char = text[from + index];
    const escapes = char === "\\" && endOfRegexEscape(text, from + index) > from + index;
    const next = closes[index + 1] ?? 0;
    const pastEscape = escapes ? (closes[index + 2] ?? 0) : 0;
    closes[index] = char === "/" ? 1 : char === "\\" ? pastEscape : char === "[" ? inClass : next;
    const classPastEscape = escapes ? inClassAfter : 0;
    inClassAfter = inClass;
    inClass = char === "]" ? next : char === "\\" ? classPastEscape : inClass;
  }
  return { from, closes };
}

/** Whether the `/` at `at` in `text` may open a regex literal after the token `previous`. `</` closes a JSX tag: nothing compares a value with a regex literal. */
function mayBeginRegex(text: string, at: number, previous: string): boolean {
  return text[at - 1] !== "<" && (!endsAnOperand(previous) || followsABlock(text, at, previous));
}

/** Whether the `/` at `at` in `text` starts its line after a `}` (`previous`): there it follows a block far more often than it divides a value. `/>` closes a JSX tag. */
function followsABlock(text: string, at: number, previous: string): boolean {
  return previous === "}" && text[at + 1] !== ">" && startsItsLine(text, at);
}

/** Whether the `/` at `at` in `text` starts its line: only whitespace is written before it on that line. It reads back over that whitespace and no further, so a long line costs nothing (A11-690). */
function startsItsLine(text: string, at: number): boolean {
  for (let index = at - 1; index >= 0; index--) {
    if (/[\n\r\u2028\u2029]/.test(text[index])) return true;
    if (!/\s/.test(text[index])) return false;
  }
  return true;
}

/** The step over the word or punctuator at `at` in `text`, after the token `previous`. A keyword after a `.` is a property's name, so it is an operand like any other name. */
function readWordOrPunctuator(text: string, at: number, previous: string): Step {
  const end = endOfWord(text, at);
  if (end > at) return { end, previous: previous === "." ? OPERAND : text.slice(at, end) };
  if (text.startsWith("++", at) || text.startsWith("--", at)) return { end: at + 2, previous: OPERAND };
  if (text.startsWith("...", at)) return { end: at + 3, previous: "..." };
  return { end: at + 1, previous: isNonNullAssertion(text, at, previous) ? previous : text[at] };
}

/** Whether `at` in `text` is TypeScript's postfix `!`, written against its operand (`previous`): what follows it reads as what follows the operand. */
function isNonNullAssertion(text: string, at: number, previous: string): boolean {
  return text[at] === "!" && text[at + 1] !== "=" && !/\s/.test(text[at - 1] ?? " ") && endsAnOperand(previous);
}

function endsAnOperand(token: string): boolean {
  return !KEYWORDS_EXPECTING_A_VALUE.has(token) && ENDS_AN_OPERAND.test(token);
}

/** Whether the `<` at `at` in `scan` may start a JSX element: it is not one already found to start none, and its text opens one. */
function mayStartElement(scan: Scan, at: number): boolean {
  return !scan.notElements.has(at) && endOfElementOpener(scan.text, at) > at;
}

/**
 * The `<` at `at` in `scan`, a JSX file's, after the token `frame.previous`: a whole element where an expression may start, which is pushed as a frame, else a punctuator.
 * A `<` whose element is not closed by its own name is none, as in the generic function type `<T>(x: T) => T`: what was read of it is dropped, and it is read as code.
 */
function readAngle(scan: Scan, stack: Frame[], frame: CodeFrame, at: number): void {
  if (endsAnOperand(frame.previous) || !mayStartElement(scan, at)) return moveTo(frame, readWordOrPunctuator(scan.text, at, frame.previous));
  frame.waitingFor = "element";
  frame.waitingAt = at;
  pushElement(scan, stack, at);
}

/** Pushes the element whose `<` is at `at`, and its first tag. The element reads its own comments and parentheses: if it fails, they are dropped and the caller's are as they were. */
function pushElement(scan: Scan, stack: Frame[], at: number): void {
  const { parentheses: savedParentheses, skippedDependent: savedSkippedDependent } = scan;
  stack.push({ kind: "element", at, commentsMark: scan.comments.length, savedParentheses, savedSkippedDependent, open: null, end: at });
  scan.parentheses = noParentheses();
  scan.skippedDependent = false;
  scan.openElements += 1;
  stack.push({ kind: "tag", at, end: at + 1, previous: "", waitingFor: null });
}

/** The next piece of the element on top of `stack`: its next tag, its next `{…}` of code, its next JSX text, or its end, which is a failure where something is left open. */
function advanceElement(scan: Scan, stack: Frame[], frame: ElementFrame): void {
  const { text } = scan;
  if (frame.open === null) return endElement(scan, stack, frame);
  if (frame.end >= text.length) return failElement(scan, stack);
  if (text[frame.end] === "<") stack.push({ kind: "tag", at: frame.end, end: frame.end + 1, previous: "", waitingFor: null });
  else if (text[frame.end] === "{") stack.push(codeFrame({ from: frame.end + 1, jsx: true, lowestDepth: 0 }));
  else readJsxText(scan, stack, frame);
}

/** The JSX text of `frame` from its end, which holds no comment, string or template; where there is none, the element is none. */
function readJsxText(scan: Scan, stack: Frame[], frame: ElementFrame): void {
  const end = endOfJsxText(scan.text, frame.end);
  if (end > frame.end) frame.end = end;
  else failElement(scan, stack);
}

/** The element on top of `stack` is read to its end: its comments stay recorded. */
function endElement(scan: Scan, stack: Frame[], frame: ElementFrame): void {
  leaveElement(scan, frame);
  returnFrom(scan, stack, frame.end);
}

/** Gives the caller of `frame`'s element back what was its own before it. An element reads under no `(` of its caller, so what it skipped makes no reading of the caller's dependent. */
function leaveElement(scan: Scan, frame: ElementFrame): void {
  scan.parentheses = frame.savedParentheses;
  scan.skippedDependent = frame.savedSkippedDependent;
  scan.openElements -= 1;
}

/**
 * The element on top of `stack`, or the tag it is reading, is no element: what it recorded is dropped, and it returns its own `<`, which its caller reads as a punctuator. Every `<` of an
 * element still open now, read with no `(` open, is no element either: an attempt from it reads the same text with the same elements open above it, and fails where this one does (A11-690).
 */
function failElement(scan: Scan, stack: Frame[]): void {
  if (stack[stack.length - 1].kind === "tag") stack.pop();
  const element = stack[stack.length - 1] as ElementFrame;
  scan.comments.length = element.commentsMark;
  leaveElement(scan, element);
  scan.notElements.add(element.at);
  for (let open = element.open; open !== null; open = open.outer) if (open.clean) scan.notElements.add(open.at);
  returnFrom(scan, stack, element.at);
}

/** The next piece of the tag on top of `stack`: its next token, or its end at the `>`, which opens, closes or leaves open the element beneath it. */
function advanceTag(scan: Scan, stack: Frame[], frame: TagFrame): void {
  const { text } = scan;
  if (frame.end >= text.length) return failElement(scan, stack);
  if (text[frame.end] === ">") return endTag(scan, stack, frame);
  readTagToken(scan, stack, frame);
}

/** The tag of `frame` ends at its `>`. TypeScript closes only the innermost open element, and only by its own name. */
function endTag(scan: Scan, stack: Frame[], frame: TagFrame): void {
  const element = stack[stack.length - 2] as ElementFrame;
  const name = tagName(scan.text, frame.at);
  if (scan.text[frame.at + 1] !== "/") element.open = frame.previous === "/" ? element.open : { name, outer: element.open, at: frame.at, clean: scan.parentheses.open.kind === "none" };
  else if (element.open?.name === name) element.open = element.open.outer;
  else return failElement(scan, stack);
  returnFrom(scan, stack, frame.end + 1);
}

/** The name the tag at `at` in `text` gives. */
function tagName(text: string, at: number): string {
  const from = endOfTagStart(text, at);
  return text.slice(from, endOfTagName(text, from));
}

/** The step over the token at the end of `frame`, a tag's, given the token before it. A comment there is one, as it is in code. Braces and an element or type arguments are pushed as frames. */
function readTagToken(scan: Scan, stack: Frame[], frame: TagFrame): void {
  const { text } = scan;
  const at = frame.end;
  const char = text[at];
  const commentEnd = char === "/" ? endOfComment(scan, at) : at;
  if (/\s/.test(char)) frame.end = at + 1;
  else if (commentEnd > at) frame.end = record(scan, [at, commentEnd]);
  else if (char === "{") pushBraces(stack, frame, at);
  else if (char === "<") readAngleInTag(scan, stack, frame, at);
  else moveTo(frame, { end: Math.max(endOfAttributeString(text, at), at + 1), previous: char });
}

function pushBraces(stack: Frame[], frame: TagFrame, at: number): void {
  frame.waitingFor = "braces";
  stack.push(codeFrame({ from: at + 1, jsx: true, lowestDepth: 0 }));
}

/** What the `<` at `at` in a tag starts: after `=` an element given as an attribute's value (`a=<b/>`), else the tag's type arguments (`<Select<string>`), which are types, read as code with no element in it. */
function readAngleInTag(scan: Scan, stack: Frame[], frame: TagFrame, at: number): void {
  if (frame.previous !== "=") {
    frame.waitingFor = "types";
    stack.push(codeFrame({ from: at, jsx: false, lowestDepth: 0, types: true }));
  } else if (mayStartElement(scan, at)) {
    frame.waitingFor = "value";
    pushElement(scan, stack, at);
  } else moveTo(frame, { end: scan.text.length, previous: ">" });
}

/** Opens or closes a `<` of `frame`'s type arguments at the character at `at` in `scan`. The `>` of `=>` closes none. */
function trackAngle(scan: Scan, frame: CodeFrame, at: number): void {
  const { text } = scan;
  if (text[at] === "<") frame.open.push(enterOpener(scan, at));
  else if (text[at] === ">" && text[at - 1] !== "=") {
    const angle = frame.open.pop();
    if (angle !== undefined) leaveOpener(scan, angle);
  }
}

/** A reader of the sticky `pattern`: the index after its match at `at` in `text`, or `at` itself where it does not match there. */
function readerOf(pattern: RegExp): (text: string, at: number) => number {
  const sticky = new RegExp(pattern);
  return (text, at) => {
    sticky.lastIndex = at;
    return sticky.test(text) ? sticky.lastIndex : at;
  };
}
