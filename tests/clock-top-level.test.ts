// @vitest-environment node
// gwenjs/gwen#2124: only the `clock` key of the options of `use3DCamera` can ask for the real camera clock.
// Real `gwen()` builds of a game on the built package (`pnpm build` first) and the installed
// camera-core. The engine stays outside the bundle, so Node can play the game.
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { gwen } from "@gwenjs/vite";
import { build } from "vite";
import { afterEach, describe, expect, it } from "vitest";
import { root } from "./support/repo.js";

/** Only the code of camera-core behind `cameraRealClock` holds it: a camera's end on the real clock. */
const REAL_CLOCK = "realCameras.delete";

const games: string[] = [];
afterEach(() => {
  for (const game of games.splice(0)) rmSync(game, { recursive: true, force: true });
});

/** A game whose one camera is `use3DCamera(args)`, on line 6 of `src/main.js`, plain JavaScript: the line is the one written. */
const main = (args: string): string => `import { createEngine } from "@gwenjs/core/node";
import { withCleanup } from "#gwen/core";
import { RenderHostPlugin } from "@gwenjs/renderer-core";
import { CameraCorePlugin } from "@gwenjs/camera-core";
import { Camera3DPlugin, use3DCamera } from "@gwenjs/camera3d";
const camera = (bounds, options) => use3DCamera(${args});
/** Paused (\`timeScale\` 0), a camera travels 10 units in one second: the x it reaches. */
export async function play() {
  const engine = await createEngine({ maxEntities: 100 });
  try {
    await engine.use(RenderHostPlugin());
    await engine.use(CameraCorePlugin());
    await engine.use(Camera3DPlugin());
    await engine.startExternal();
    const bounds = { minX: -100, maxX: 100 };
    const [handle] = engine.run(() => withCleanup(() => camera(bounds, { bounds })));
    engine.timeScale = 0;
    handle.playPath([{ position: { x: 10, y: 0, z: 5 }, duration: 1 }]);
    for (let frame = 0; frame < 61; frame += 1) await engine.advance(1 / 60);
    return engine.inject("cameraManager").get("main")?.worldTransform.position.x;
  } finally {
    await engine.stop();
  }
}
`;

/** Builds and plays the game of `args`: is the real clock in the bundle, its notes, and the x it reaches. */
async function gameOf(args: string) {
  const game = realpathSync(mkdtempSync(path.join(tmpdir(), "camera3d-top-level-")));
  games.push(game);
  const scope = path.join(game, "node_modules/@gwenjs");
  mkdirSync(scope, { recursive: true });
  mkdirSync(path.join(game, "src"));
  symlinkSync(root, path.join(scope, "camera3d"), "dir");
  for (const name of ["core", "kit", "camera-core", "renderer-core"]) {
    symlinkSync(
      realpathSync(path.join(root, "node_modules/@gwenjs", name)),
      path.join(scope, name),
      "dir",
    );
  }
  writeFileSync(path.join(game, "package.json"), '{ "name": "game", "type": "module" }');
  writeFileSync(
    path.join(game, "gwen.config.ts"),
    `import cameraCore from "@gwenjs/camera-core/module";
import camera3d from "@gwenjs/camera3d/module";
export default { modules: [cameraCore(), camera3d()] };
`,
  );
  writeFileSync(path.join(game, "src/main.js"), main(args));
  const notes: string[] = [];
  await build({
    root: game,
    configFile: false,
    logLevel: "silent",
    plugins: gwen(),
    build: {
      outDir: path.join(game, "dist"),
      minify: false,
      lib: { entry: path.join(game, "src/main.js"), formats: ["es"], fileName: "out" },
      rollupOptions: {
        external: /^@gwenjs\/(core|kit)(\/|$)/,
        onLog(_level, log) {
          if (log.message.includes("cameraRealClock")) notes.push(log.message);
        },
      },
    },
  });
  const out = path.join(game, "dist/out.js");
  const loaded: unknown = await import(pathToFileURL(out).href);
  const play =
    typeof loaded === "object" && loaded !== null && "play" in loaded ? loaded.play : undefined;
  if (typeof play !== "function") throw new Error("the bundle has no play()");
  const x: unknown = await play();
  return { realClock: readFileSync(out, "utf8").includes(REAL_CLOCK), notes, x };
}

/** The control of each test where the real clock stays: another key in a variable leaves it out. */
const boundsOnly = async () => (await gameOf("{ bounds }")).realClock;

describe("the real clock of use3DCamera in a build", { timeout: 60_000 }, () => {
  it("bounds in a variable leave the real clock out of the bundle, with no note", async () => {
    expect(await gameOf("{ bounds }")).toEqual({ realClock: false, notes: [], x: 0 });
  });

  it.each(["options", "{ ...options }", "{ bounds, clock: options.clock }"])(
    "%s is a doubt: the real clock stays, and the note names the file and the line",
    async (args) => {
      const { realClock, notes } = await gameOf(args);

      expect(realClock).toBe(true);
      expect(notes).toEqual([expect.stringContaining("src/main.js:6 ")]);
      expect(await boundsOnly()).toBe(false);
    },
  );

  it('bounds in a variable and clock "real": the paused camera moves on the real clock', async () => {
    const real = await gameOf('{ bounds, clock: "real" }');

    expect(real).toEqual({ realClock: true, notes: [], x: 10 });
    expect(await boundsOnly()).toBe(false);
  });
});
