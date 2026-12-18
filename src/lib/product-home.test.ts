/** `productHome` reads the product's homepage from a manifest the caller may name, and from the root `package.json` when it does not. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PRODUCT_HOME_SOURCE, productHome } from "./product-home.ts";

function withRepo(body: (root: string) => void): void {
  const root = mkdtempSync(join(tmpdir(), "product-home-test-"));
  try {
    mkdirSync(join(root, "packages", "cli"), { recursive: true });
    writeFileSync(join(root, "package.json"), JSON.stringify({ name: "@example-org/root", homepage: "https://example.org/root" }));
    writeFileSync(join(root, "packages", "cli", "package.json"), JSON.stringify({ name: "example", homepage: "https://example.org/cli" }));
    body(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test("with no manifest named, the root package.json states the home, and PRODUCT_HOME_SOURCE names that file", () => {
  withRepo((root) => {
    assert.equal(PRODUCT_HOME_SOURCE, "package.json");
    assert.equal(productHome(root), "https://example.org/root");
  });
});

test("a named manifest is read instead", () => {
  withRepo((root) => {
    assert.equal(productHome(root, { manifest: "packages/cli/package.json" }), "https://example.org/cli");
  });
});

test("a manifest with no homepage gives null, never a fallback", () => {
  withRepo((root) => {
    writeFileSync(join(root, "packages", "cli", "package.json"), JSON.stringify({ name: "example" }));
    assert.equal(productHome(root, { manifest: "packages/cli/package.json" }), null);
  });
});

test("with no arguments the root is the package's own, two levels above src/lib (or dist/lib), and its package.json is read", () => {
  const own = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")) as { homepage?: string };
  assert.equal(productHome(), own.homepage ?? null);
  assert.equal(typeof productHome(), "string", "positive control: this package states a homepage");
});
