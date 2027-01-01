// @vitest-environment node
// gwenjs/gwen#2070: the build of a game does not compile an installed package, so the Vite config of
// this package does it (`gwenLibrary()`). A small source is built with that config, in a folder of its own.
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { build } from "vite";
import { afterEach, expect, it } from "vitest";
import { root } from "./support/repo.js";

const folders: string[] = [];
afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

it("the config of the package compiles what it builds: a system gets its name, a bare dev flag its guard", async () => {
  const folder = realpathSync(mkdtempSync(path.join(tmpdir(), "camera3d-library-")));
  folders.push(folder);
  mkdirSync(path.join(folder, "src"));
  const entry = path.join(folder, "src/index.ts");
  writeFileSync(
    entry,
    `import { defineSystem, onUpdate } from "#gwen/system";
export const Spin = defineSystem(() => {
  onUpdate(() => { if (__GWEN_DEV__) console.log("dev"); });
});
`,
  );
  const built = await build({
    root: folder,
    configFile: path.join(root, "vite.config.ts"),
    logLevel: "silent",
    build: { write: false, lib: { entry, formats: ["es"] } },
  });
  const [output] = Array.isArray(built) ? built : [];
  const code = output?.output[0].code;

  expect(code).toContain('defineSystem("Spin", ');
  expect(code).toContain('typeof __GWEN_DEV__ !== "undefined" ? __GWEN_DEV__ : ');
});
