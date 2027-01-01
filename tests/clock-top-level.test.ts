// @vitest-environment node
// gwenjs/gwen#2124 and #2408: what asks for the real camera clock is the `clock` key of the options
// of `use3DCamera`, of `getCamera3dHandle` of the service `camera3d`, or of `shake` of a handle.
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

/** A camera of the service `camera3d`, made with `options`. */
const serviceCamera = (options: string): string =>
  `engine.inject("camera3d").getCamera3dHandle(${options})`;

/** A camera with no clock of its own, and `shakes`, which shakes it. */
const shaken = (shakes: string): string =>
  `{ const camera = use3DCamera({ priority: 1 }); ${shakes}; return camera; }`;

/** A log handler that keeps the lines about the real clock in `notes`. */
const keepNotes =
  (notes: string[]) =>
  (_level: string, log: { message: string }): void => {
    if (log.message.includes("cameraRealClock")) notes.push(log.message);
  };

const games: string[] = [];
afterEach(() => {
  for (const game of games.splice(0)) rmSync(game, { recursive: true, force: true });
});

/** A game whose camera is `camera`, on line 6 of `src/main.js`: plain JavaScript, the line is the one written. */
const main = (camera: string): string => `import { createEngine } from "@gwenjs/core/node";
import { withCleanup } from "#gwen/core";
import { RenderHostPlugin } from "@gwenjs/renderer-core";
import { CameraCorePlugin } from "@gwenjs/camera-core";
import { Camera3DPlugin, use3DCamera } from "@gwenjs/camera3d";
const make = (engine, bounds, options) => ${camera};
/** Paused (\`timeScale\` 0), a camera travels 10 units in one second: the x it reaches, and how many frames turn it. */
export async function play() {
  const engine = await createEngine({ maxEntities: 100 });
  try {
    await engine.use(RenderHostPlugin());
    await engine.use(CameraCorePlugin());
    await engine.use(Camera3DPlugin());
    await engine.startExternal();
    const bounds = { minX: -100, maxX: 100 };
    const [handle] = engine.run(() => withCleanup(() => make(engine, bounds, { bounds })));
    engine.timeScale = 0;
    handle.playPath([{ position: { x: 10, y: 0, z: 5 }, duration: 1 }]);
    const pose = () => engine.inject("cameraManager").get("main")?.worldTransform;
    let turned = 0;
    let before = JSON.stringify(pose()?.rotation);
    for (let frame = 0; frame < 61; frame += 1) {
      await engine.advance(1 / 60);
      const now = JSON.stringify(pose()?.rotation);
      if (frame > 0 && now !== before) turned += 1;
      before = now;
    }
    return { x: pose()?.position.x, turned };
  } finally {
    await engine.stop();
  }
}
`;

/** A game folder that lists the modules of camera-core and of this package, both installed. */
function newGame(): string {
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
  return game;
}

/** Builds and plays the game of `camera`: is the real clock in the bundle, its notes, and what `play` gives. */
async function gameOf(camera: string) {
  const game = newGame();
  writeFileSync(path.join(game, "src/main.js"), main(camera));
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
        onLog: keepNotes(notes),
      },
    },
  });
  const out = path.join(game, "dist/out.js");
  const loaded: unknown = await import(pathToFileURL(out).href);
  const play =
    typeof loaded === "object" && loaded !== null && "play" in loaded ? loaded.play : undefined;
  if (typeof play !== "function") throw new Error("the bundle has no play()");
  const played: unknown = await play();
  return { realClock: readFileSync(out, "utf8").includes(REAL_CLOCK), notes, played };
}

/** What a paused camera does: nothing, or the whole path. */
const STILL = { x: 0, turned: 0 };
const MOVES = { x: 10, turned: 0 };

/** The control of each test where the real clock stays: another key in a variable leaves it out. */
const boundsOnly = async () => (await gameOf("use3DCamera({ bounds })")).realClock;

describe("the real clock of use3DCamera in a build", { timeout: 60_000 }, () => {
  it("bounds in a variable leave the real clock out of the bundle, with no note", async () => {
    expect(await gameOf("use3DCamera({ bounds })")).toEqual({
      realClock: false,
      notes: [],
      played: STILL,
    });
  });

  it.each(["options", "{ ...options }", "{ bounds, clock: options.clock }"])(
    "%s is a doubt: the real clock stays, and the note names the file and the line",
    async (args) => {
      const { realClock, notes } = await gameOf(`use3DCamera(${args})`);

      expect(realClock).toBe(true);
      expect(notes).toEqual([expect.stringContaining("src/main.js:6 ")]);
      expect(await boundsOnly()).toBe(false);
    },
  );

  it('bounds in a variable and clock "real": the paused camera moves on the real clock', async () => {
    const real = await gameOf('use3DCamera({ bounds, clock: "real" })');

    expect(real).toEqual({ realClock: true, notes: [], played: MOVES });
    expect(await boundsOnly()).toBe(false);
  });

  it("the whole game of bounds in a variable, engine and generated entry included, has no real clock and no note", async () => {
    const game = newGame();
    mkdirSync(path.join(game, "src/scenes"));
    writeFileSync(
      path.join(game, "src/scenes/Level.ts"),
      `import { defineScene } from "@gwenjs/core/scene";
import { use3DCamera } from "@gwenjs/camera3d";
const bounds = { minX: Number(location.hash), maxX: 4321 };
export const Level = defineScene("Level", () => { use3DCamera({ bounds }); });
`,
    );
    const notes: string[] = [];
    const built = await build({
      root: game,
      configFile: false,
      logLevel: "silent",
      plugins: gwen(),
      build: {
        write: false,
        minify: false,
        rollupOptions: { input: "/@gwenjs/gwen-entry", onLog: keepNotes(notes) },
      },
    });
    if (!("output" in built)) throw new Error("one build, one output");
    const code = built.output.map((file) => (file.type === "chunk" ? file.code : "")).join("\n");

    // The game holds its scene, the service of this package and the frame of camera-core.
    for (const part of ["maxX: 4321", "getCamera3dHandle", "viewports.delete"]) {
      expect(code).toContain(part);
    }
    expect({ realClock: code.includes(REAL_CLOCK), notes }).toEqual({
      realClock: false,
      notes: [],
    });
  });

  it('getCamera3dHandle with clock "real", next to bounds in a variable or alone: its paused camera moves', async () => {
    const real = serviceCamera('{ bounds, clock: "real" }');

    for (const camera of [real, `(use3DCamera({ bounds, priority: -1 }), ${real})`]) {
      expect(await gameOf(camera)).toEqual({ realClock: true, notes: [], played: MOVES });
    }
  });

  it.each(["", "{ bounds }", '{ bounds, clock: "sim" }'])(
    "getCamera3dHandle(%s) leaves the real clock out of the bundle, with no note",
    async (options) => {
      expect(await gameOf(serviceCamera(options))).toEqual({
        realClock: false,
        notes: [],
        played: STILL,
      });
    },
  );

  it("getCamera3dHandle with its options in a variable is a doubt: the real clock stays", async () => {
    expect((await gameOf(serviceCamera("options"))).realClock).toBe(true);
  });
});

describe("the real clock of shake in a build", { timeout: 60_000 }, () => {
  it.each([
    'camera.shake(1, { clock: "real" })',
    'camera?.shake(1, { decay: 0.5, clock: "real" })',
    'const { shake } = camera; shake(1, { clock: "real" })',
    'const real = { clock: "real" }; camera.shake(1, real)',
  ])("%s turns the paused camera, with no note", async (shakes) => {
    const { realClock, notes, played } = await gameOf(shaken(shakes));

    expect({ realClock, notes }).toEqual({ realClock: true, notes: [] });
    expect(played).toEqual({ x: 0, turned: expect.any(Number) });
    expect(played).not.toEqual(STILL);
  });

  it.each([
    "camera.shake(1)",
    "camera.shake(1, { decay: 2 })",
    'camera.shake(1, { clock: "sim" })',
    // Another method of this name: its options are not the second argument.
    '({ shake() {} }).shake({ clock: "real" })',
  ])("%s leaves the real clock out of the bundle, with no note", async (shakes) => {
    expect(await gameOf(shaken(shakes))).toEqual({ realClock: false, notes: [], played: STILL });
  });
});
