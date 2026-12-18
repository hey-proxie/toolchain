/** The isolation gate's notion of "internal" is a scope the caller names, or the one its own root package.json carries: no organisation is built in. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { internalDependencies, packedRangeProblems } from "./isolation-gate.ts";

const manifest = (name: string, version: string, dependencies: Record<string, string> = {}) => ({ name, version, dependencies });

test("packedRangeProblems checks only the scope of the package under test by default, and the `scope` option names another", () => {
  const packed = [manifest("@example-org/app", "1.0.0", { "@example-org/lib": "workspace:*", "@elsewhere/lib": "workspace:*" }), manifest("@example-org/lib", "1.0.0")];
  assert.deepEqual(packedRangeProblems(packed), ["@example-org/app -> @example-org/lib@workspace:*: the workspace: protocol reached the tarball"]);
  assert.deepEqual(packedRangeProblems(packed, { scope: "@elsewhere" }), ["@example-org/app -> @elsewhere/lib@workspace:*: the workspace: protocol reached the tarball"]);
});

test("packedRangeProblems on an unscoped package with no `scope` throws instead of checking nothing", () => {
  assert.throws(() => packedRangeProblems([manifest("app", "1.0.0")]), /isolation-gate needs `scope`: the package name has none/);
  assert.deepEqual(packedRangeProblems([manifest("app", "1.0.0")], { scope: "@example-org" }), []);
});

function withRepo(files: Record<string, object>, body: (root: string) => void): void {
  const root = mkdtempSync(join(tmpdir(), "isolation-gate-test-"));
  try {
    for (const [path, content] of Object.entries(files)) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), JSON.stringify(content));
    }
    body(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

const WORKSPACE = {
  "package.json": { name: "@example-org/root", private: true },
  "packages/app/package.json": { name: "@example-org/app", version: "1.0.0", dependencies: { "@example-org/lib": "^1.0.0", "@elsewhere/lib": "^1.0.0" } },
  "packages/pdf/package.json": { name: "@example-org/lib", version: "1.0.0" },
};

test("internalDependencies follows the root's scope by default, finds a sibling by NAME, and `scope` names another", () => {
  withRepo(WORKSPACE, (root) => {
    assert.deepEqual(internalDependencies(join(root, "packages", "app")), [join(root, "packages", "pdf")]);
    assert.deepEqual(internalDependencies(join(root, "packages", "app"), { scope: "@elsewhere" }), []);
  });
});

test("internalDependencies on an unscoped root with no `scope` throws", () => {
  withRepo({ ...WORKSPACE, "package.json": { name: "unscoped-root" } }, (root) => {
    assert.throws(() => internalDependencies(join(root, "packages", "app")), /isolation-gate needs `scope`: the root package.json name has none/);
  });
});

test("packedRangeProblems on no manifests is empty, as it was before a scope was needed", () => {
  assert.deepEqual(packedRangeProblems([]), []);
});
