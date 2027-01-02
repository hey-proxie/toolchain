/**
 * A11-690: inputs that made `blankComments` quadratic or too deep for the stack. Each runs under a time limit, far below the 36 to 51 s the quadratic reading took, and far above the
 * 0.1 to 0.3 s it takes now, so a slow CI host does not fail it and a quadratic regression does. Each also checks the exact output, so a scanner that is fast and wrong fails.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { blankComments } from "./blank-comments.ts";

const LIMIT_MS = 3000;

/** `text` read by `blankComments`, which must neither throw nor take `limitMs`. */
function blankedInTime(text: string, jsx: boolean, limitMs = LIMIT_MS): string {
  const started = performance.now();
  const blanked = blankComments(text, { jsx });
  const elapsed = performance.now() - started;
  assert.ok(elapsed < limitMs, `took ${Math.round(elapsed)} ms, over the ${limitMs} ms limit`);
  return blanked;
}

/** `comment` as `blankComments` leaves it. */
function withSpaces(comment: string): string {
  return comment.replace(/[^\n]/g, " ");
}

test("100,000 slashes after a } on one 2.5 MB line are read in linear time", () => {
  const code = "a={}/bb;x=1;y=2;z=3;w=44;".repeat(100_000);
  const comment = "/* end */";
  assert.equal(blankedInTime(`${code}${comment}`, false), `${code}${withSpaces(comment)}`);
});

test("a / that starts its line after a } and whitespace is still a regex literal, and the walk back over whitespace stops at the line", () => {
  const text = `${"{}\n".repeat(1000)}\n   /'/.test(x); // real`;
  assert.equal(blankedInTime(text, false), text.replace("// real", withSpaces("// real")));
});

test(".tsx: 20,000 lines of `const x = <a>;` are read in linear time", () => {
  const code = "const x = <a>;\n".repeat(20_000);
  const comment = "// end";
  assert.equal(blankedInTime(`${code}${comment}`, true), `${code}${withSpaces(comment)}`);
});

test("a template 20,000 deep in ${} is read without throwing, and its comment is blanked", () => {
  const comment = "/* deep */";
  const text = (inner: string): string => `${"`${".repeat(20_000)}${inner}a${"}`".repeat(20_000)}`;
  assert.equal(blankedInTime(text(comment), false), text(withSpaces(comment)));
});

test(".tsx: an element 20,000 deep in its own braces is read without throwing, and its comment is blanked", () => {
  const comment = "/* deep */";
  const text = (inner: string): string => `x = ${"<a>{".repeat(20_000)}${inner}1${"}</a>".repeat(20_000)}`;
  assert.equal(blankedInTime(text(comment), true), text(withSpaces(comment)));
});

test("100,000 /* with no closer are read in linear time, and none is a comment", () => {
  const text = "a; /* x\n".repeat(100_000);
  assert.equal(blankedInTime(text, false), text);
});

test("a /* with no closer before a // comment leaves that comment blanked", () => {
  const text = "a; /* x\nb; // y\nc;";
  assert.equal(blankedInTime(text, false), `a; /* x\nb; ${withSpaces("// y")}\nc;`);
});

test(".tsx: an element that fails with a ( left open in its braces does not hide the comment of an inner element that would succeed on its own", () => {
  const text = "x = <A>{ if ( } ;<B>{ y ) / a /* c */ }</B></A>";
  assert.equal(blankedInTime(text, true), `x = <A>{ if ( } ;<B>{ y ) / a ${withSpaces("/* c */")} }</B></A>`);
});

for (const unclosed of ["x=<a>{", "x=<a<", "if(<a>{", "if(<a<", "if(<a>{)", "if(<a<)"]) {
  test(`.tsx: \`${unclosed}\` 30,000 times is read in linear time (HEY-257, HEY-269, HEY-307)`, () => {
    const code = `${unclosed.repeat(30_000)}\n`;
    const comment = "// end";
    assert.equal(blankedInTime(`${code}${comment}`, true, 2000), `${code}${withSpaces(comment)}`);
  });
}

test(".tsx: `x=<a>{` 30,000 times closed by `}</b>` 30,000 times is read in linear time (HEY-270)", () => {
  const text = (comment: string, last: string): string => `${"x=<a>{".repeat(30_000)}${comment}${"}</b>".repeat(30_000)}\n${last}`;
  assert.equal(blankedInTime(text("/* c */", "// end"), true, 2000), text(withSpaces("/* c */"), withSpaces("// end")));
});

for (const [opening, closing] of [["x=<a>{(", "}</b>"], ["x=<a>{)", "}</b>"], ["x=<a>{", ")}</b>"], ["if(<a>{", "}</b>"], ["x=<a>{((", "}</b>)"]]) {
  test(`.tsx: \`${opening}\` 30,000 times closed by \`${closing}\` 30,000 times is read in linear time (HEY-309)`, () => {
    const text = (comment: string, last: string): string => `${opening.repeat(30_000)}${comment}${closing.repeat(30_000)}\n${last}`;
    assert.equal(blankedInTime(text("/* c */", "// end"), true, 2000), text(withSpaces("/* c */"), withSpaces("// end")));
  });
}

test(".tsx: `if(<a>{)` with a comment after each `)`, 30,000 times, is read in linear time (HEY-307)", () => {
  const text = (comment: string): string => `if(<a>{) ${comment}\n`.repeat(30_000);
  assert.equal(blankedInTime(text("/* c */"), true, 2000), text(withSpaces("/* c */")));
});

test(".tsx: 30,000 `(` closed one after another under unclosed elements are read in linear time (HEY-307)", () => {
  const code = `x=<a<${"(<".repeat(30_000)}${")".repeat(30_000)}\n`;
  const comment = "// end";
  assert.equal(blankedInTime(`${code}${comment}`, true, 2000), `${code}${withSpaces(comment)}`);
});

for (const unclosed of ["[/", "[/${", "\\/>)", "[/\\]"]) {
  test(`\`${unclosed}\` 60,000 times on one line, each \`/\` a regex literal that never closes, is read in linear time (HEY-686)`, () => {
    const code = `${unclosed.repeat(60_000)}\n`;
    const comment = "// end";
    assert.equal(blankedInTime(`${code}${comment}`, false, 2000), `${code}${withSpaces(comment)}`);
  });
}

test(".tsx: slashes that never close, read again from further back on their line by each failed element, are read in linear time (HEY-686)", () => {
  const code = `${"<T>if[/\"${=<a b=<T>[/".repeat(16_000)}\n`;
  const comment = "// end";
  assert.equal(blankedInTime(`${code}${comment}`, true), `${code}${withSpaces(comment)}`);
});

/** Runs `blankComments` on the text that the expression `text` makes, as `.tsx`, in a process of its own with a heap of `megabytes`, which it must not run out of. */
function assertReadInHeap(text: string, megabytes: number): void {
  const scanner = JSON.stringify(new URL("./blank-comments.ts", import.meta.url).href);
  const script = `const { blankComments } = await import(${scanner}); blankComments(${text}, { jsx: true });`;
  const run = spawnSync(process.execPath, [`--max-old-space-size=${megabytes}`, "--experimental-strip-types", "--input-type=module", "--eval", script], { encoding: "utf8" });
  assert.equal(run.status, 0, run.stderr);
}

test(".tsx: 4,000,000 `)` that close no `(`, under braces that stay open, are read in a 256 MB heap (HEY-307)", () => {
  assertReadInHeap('"x=<a>{" + ")".repeat(4_000_000)', 256);
});

test(".tsx: braces that each read the same `(` again do not each keep a copy of them, and are read in a 384 MB heap (HEY-309)", () => {
  assertReadInHeap('"</<a(/{".repeat(4800) + "}".repeat(4800)', 384);
});

test(".tsx: 17,000,000 short braces in one element are read without throwing, as none is remembered (HEY-270)", () => {
  const code = `x = <a>${"{a}".repeat(17_000_000)}</a>;`;
  const comment = "// end";
  assert.equal(blankedInTime(`${code}${comment}`, true, 30_000), `${code}${withSpaces(comment)}`);
});

/** Space that makes braces long enough to be remembered. */
const LONG = " ".repeat(100);

/** Each of these has one comment, `/* c *\/`, which is lost where a reading is skipped that must be done again (HEY-257, HEY-270), where a skip does not do to the parentheses what the reading did (HEY-309), or where skipping drops the comments read before. */
const READ_AGAIN = [
  ["outside any element, the comments up to the end of the text count", "x = `${<a>{ /* c */"],
  ["inside a control statement's head, braces that ran out elsewhere may close", "x = <A>{ if (<a>{ ) /\"/ } } don't </A>; /* c */"],
  ["braces that ran out inside a control statement's head may close outside it", "x = <A>{ if ( } y = <B< ) />/ ` b> don't </B>; /* c */"],
  ["braces that ran out by skipping others that depend on the open ( may close inside a head", "x = <A>{ if (<a>{<b>{ ) /\"/ } } } don't </A>; /* c */"],
  ["braces that leave a ( open are read again", `x = <A>{ <a>{ if ( ${LONG}}</b> ) /"/ }</A>; /* c */`],
  ["a ) that decides nothing may be followed by one that closes a head", "x = <A>{ if ((<a>{ ) ) /\"/ } } don't </A>; /* c */"],
  ["an inner ( that decided nothing may be inside one that closes a head", "x = <A>{ if (<a<(>{ ) )/\"/ } } don't </A>; /* c */"],
  ["a ) before a ! may close a head, where the ! is no non-null assertion", "x = <A>{ if (<a>{ )!/\"/ } } don't </A>; /* c */"],
  ["a ) before a < may close a head, where the < opens an element", "x = <A>{ if (<a>{ ) <b>\"</b> } } don't </A>; /* c */"],
  ["braces whose ) may decide the next token are read again", `x = <A>{ if (<a>{ ) /"/ /* c */\n${LONG}}</b> }</A>;`],
  ["skipped braces close the ( around them", `x = <A>{ if ((<a>{ ) ${LONG}}</b> ) /"/ }</A>; /* c */`],
  ["braces that skip others count what those closed among what they closed", `x = <A>{ <a>{) if (${LONG} }} ) /"/ }</A>; /* c */`],
  ["a ( that skipped braces left open is closed, then one beneath it", `x = <A>{ if (<a>{ ( ${LONG}}</b> ) ) /"/ }</A>; /* c */`],
  ["a ( that skipped braces left open still opens a head", `x = <A>{ ( <a>{ if ( ${LONG}}</b> ) /"/ ) }</A>; /* c */`],
  ["a head that skipped braces left open on another ( is still one", `x = <A>{ ( <r>{ if ( ${LONG}}> <q><c>{ ) /"/ } ) } don't </A>; /* c */`],
  ["a head stays open beneath the ( that skipped braces left open", `x = <A>{ if ( <c>{ ( ${LONG}}</d> <a>{<b>{ ) ) /"/ } } } don't </A>; /* c */`],
  ["a ( closed by a template in braces stays closed for the braces around it", `x = <A>{ if ((<a>{ \`\${ ) }\` ${LONG}}</b> ) /"/ }</A>; /* c */`],
  ["a ) in a template that decides the next token keeps the braces around it from being remembered", `x = <A>{ if (<a>{ \`\${ ) /"/ /* c */ }\` }</b>\n${LONG}}\` }</b> }</A>;`],
  ["a comment in braces that are skipped is still blanked", `x = <A>{ <a>{ /* c */ ${LONG}}</b> }</A>;`],
];

for (const [why, text] of READ_AGAIN) {
  test(`.tsx: ${why}`, () => {
    assert.equal(blankedInTime(text, true), text.replace("/* c */", withSpaces("/* c */")));
  });
}

test(".tsx: braces that skipped others are remembered with what those left open, so a string there still hides what reads like a comment (HEY-309)", () => {
  const text = `x = <A>{ if (<a>{(${LONG}}}</z> )/"/  </A>; /* c */`;
  assert.equal(blankedInTime(text, true), text);
});
