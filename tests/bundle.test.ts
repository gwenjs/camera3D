// @vitest-environment node
// A game that imports this package and uses nothing of it holds none of its code (gwenjs/gwen#2050).
// Real `vite build` of a game, on the built package (`pnpm build` first), resolved like an installed one.
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { engineEntryAliases } from "@gwenjs/vite";
import { build } from "vite";
import { afterEach, describe, expect, it } from "vitest";
import { root } from "./support/repo.js";

const games: string[] = [];
afterEach(() => {
  for (const game of games.splice(0)) rmSync(game, { recursive: true, force: true });
});

/** The code of the game whose entry is `source`, built with this package in its `node_modules`; `dev` sets `__GWEN_DEV__`. */
async function bundleOf(source: string, dev?: boolean): Promise<string> {
  const game = mkdtempSync(path.join(tmpdir(), "camera3d-bundle-"));
  games.push(game);
  mkdirSync(path.join(game, "node_modules/@gwenjs"), { recursive: true });
  symlinkSync(root, path.join(game, "node_modules/@gwenjs/camera3d"), "dir");
  writeFileSync(path.join(game, "game.js"), source);
  const built = await build({
    root: game,
    configFile: false,
    logLevel: "silent",
    resolve: { alias: engineEntryAliases() },
    define: dev === undefined ? {} : { __GWEN_DEV__: String(dev) },
    build: { write: false, rollupOptions: { input: path.join(game, "game.js") } },
  });
  if (!("output" in built)) throw new Error("one build, one output");
  return built.output.map((file) => (file.type === "chunk" ? file.code : file.fileName)).join("\n");
}

const EMPTY_GAME = 'console.log("empty game");\n';

describe("the bundle of a game", () => {
  it.each([
    ["@gwenjs/camera3d", "{ use3DCamera }"],
    ["@gwenjs/camera3d/module", "camera3d"],
  ])(
    "an empty game that imports %s and does not use it is the empty game",
    async (entry, binding) => {
      const empty = await bundleOf(EMPTY_GAME);
      expect(await bundleOf(`import ${binding} from "${entry}";\n${EMPTY_GAME}`)).toBe(empty);
      expect(await bundleOf(`import "${entry}";\n${EMPTY_GAME}`)).toBe(empty);
    },
  );

  it("a game that uses use3DCamera holds its code", async () => {
    const used = `import { use3DCamera } from "@gwenjs/camera3d";\nconsole.log(use3DCamera);\n`;
    expect(await bundleOf(used)).toContain("camera3d:use3DCamera");
  });

  it("a prod build holds nothing of the camera-core check, and a dev build holds it", async () => {
    const used = `import { use3DCamera } from "@gwenjs/camera3d";\nconsole.log(use3DCamera);\n`;
    const line = "modules: [camera3d()]";

    expect({
      prod: (await bundleOf(used, false)).includes(line),
      dev: (await bundleOf(used, true)).includes(line),
    }).toEqual({ prod: false, dev: true });
  });

  it("a prod build holds nothing of the check of the plugin, and a dev build holds it", async () => {
    const used = `import { use3DCamera } from "@gwenjs/camera3d";\nconsole.log(use3DCamera);\n`;
    const line = "await engine.use(Camera3DPlugin())";

    expect({
      prod: (await bundleOf(used, false)).includes(line),
      dev: (await bundleOf(used, true)).includes(line),
    }).toEqual({ prod: false, dev: true });
  });

  it("a prod build holds nothing of the check of the bounds, and a dev build holds it", async () => {
    const used = `import { use3DCamera } from "@gwenjs/camera3d";\nconsole.log(use3DCamera);\n`;
    const [prod, dev] = [await bundleOf(used, false), await bundleOf(used, true)];

    for (const text of ["CAMERA3D:INVALID_BOUNDS", "gwenjs.github.io/camera3D"]) {
      expect({ prod: prod.includes(text), dev: dev.includes(text) }).toEqual({
        prod: false,
        dev: true,
      });
    }
  });
});
