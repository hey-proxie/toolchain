/**
 * A11-690: inputs that made `blankComments` quadratic or too deep for the stack. Each runs under a time limit, far below the 36 to 51 s the quadratic reading took, and far above the
 * 0.1 to 0.3 s it takes now, so a slow CI host does not fail it and a quadratic regression does. Each also checks the exact output, so a scanner that is fast and wrong fails.
 */
import assert from "node:assert/strict";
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

for (const unclosed of ["x=<a>{", "x=<a<", "if(<a>{", "if(<a<"]) {
  test(`.tsx: \`${unclosed}\` 30,000 times is read in linear time (HEY-257, HEY-269)`, () => {
    const code = `${unclosed.repeat(30_000)}\n`;
    const comment = "// end";
    assert.equal(blankedInTime(`${code}${comment}`, true, 2000), `${code}${withSpaces(comment)}`);
  });
}

/** Each of these has one comment, `/* c *\/`, which is lost where reading that ran out once is skipped where it must be read again (HEY-257). */
const READ_AGAIN = [
  ["outside any element, the comments up to the end of the text count", "x = `${<a>{ /* c */"],
  ["inside a control statement's head, braces that ran out elsewhere may close", "x = <A>{ if (<a>{ ) /\"/ } } don't </A>; /* c */"],
  ["braces that ran out inside a control statement's head may close outside it", "x = <A>{ if ( } y = <B< ) />/ ` b> don't </B>; /* c */"],
  ["braces that ran out by skipping others that depend on the open ( may close inside a head", "x = <A>{ if (<a>{<b>{ ) /\"/ } } } don't </A>; /* c */"],
];

for (const [why, text] of READ_AGAIN) {
  test(`.tsx: ${why}`, () => {
    assert.equal(blankedInTime(text, true), text.replace("/* c */", withSpaces("/* c */")));
  });
}
