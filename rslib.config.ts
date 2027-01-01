import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "@rslib/core";
// RELATIVE, never `@hey-proxie/toolchain/rslib-presets`: this package's build cannot import the package it is about to make (ADR 0043,
// done-when 5), and this repository's own tree has no `dist` to resolve it to.
import { libraryPreset } from "./src/rslib-presets.ts";

const pkg = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8"));

// `tsconfig.json` is the checker and takes in the tests and scripts, so the declarations are read from `tsconfig.build.json`, which leaves them out.
const preset = libraryPreset(pkg, { dir: fileURLToPath(new URL(".", import.meta.url)) });
// `toolchain` is a bin with no export of its own, so the map the entries are derived from does not name it.
preset.lib[0].source.entry["toolchain-cli"] = "./src/toolchain-cli.ts";

export default defineConfig({
  ...preset,
  source: { tsconfigPath: "./tsconfig.build.json" },
});
