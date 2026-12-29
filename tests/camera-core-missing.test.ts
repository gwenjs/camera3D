/** `use3DCamera` on an engine with no camera-core. Real engine, real scenes. */
import { CameraCorePlugin, CameraSystem } from "@gwenjs/camera-core";
import { createRealEngine, startScenes } from "@gwenjs/core/testing";
import type { RealEngineHandle } from "@gwenjs/core/testing";
import { RenderHostPlugin } from "@gwenjs/renderer-core";
import { afterEach, describe, expect, it } from "vitest";
import type { GwenEngine } from "#gwen/core";
import { defineSystem } from "#gwen/system";
import { defineActor, definePrefab, useActor } from "#gwen/actor";
import { defineScene, onEnter, useSystem } from "#gwen/scene";
import { Camera3DPlugin } from "../src/plugin.js";
import type { Use3DCameraOpts } from "../src/types.js";
import { use3DCamera } from "../src/use-3d-camera.js";
import { invalidClock } from "./support/unchecked-clock.js";

const opened: RealEngineHandle[] = [];
afterEach(async () => {
  for (const handle of opened.splice(0)) await handle.dispose();
});

/** What the game reads: the code, the call, and the line to write. */
const REFUSED = {
  code: "CORE:PLUGIN_NOT_FOUND",
  pluginName: "camera-core",
  message: expect.stringMatching(/use3DCamera\(\)[^]*gwen\.config\.ts: modules: \[camera3d\(\)\]/),
};

/** A real engine with the render host and no camera-core. */
async function open(): Promise<GwenEngine> {
  const handle = await createRealEngine({ variant: "light", maxEntities: 64, scenes: true });
  opened.push(handle);
  await handle.engine.use(RenderHostPlugin());
  return handle.engine;
}

/** What `run` throws or rejects with, or `undefined`. */
async function failure(run: () => unknown): Promise<unknown> {
  try {
    await run();
    return undefined;
  } catch (error) {
    return error;
  }
}

/** Starts the engine on one scene, whose factory runs `level`. */
async function play(engine: GwenEngine, level: () => void = () => {}): Promise<void> {
  const Level = defineScene("CameraCoreLevel", level);
  await startScenes(engine, (scenes) => scenes.register(Level), "CameraCoreLevel");
  await engine.startExternal();
}

/** A system whose setup makes the camera, outside any scene. */
const Filming = defineSystem("Filming", () => void use3DCamera());

/** What one call threw, and how many entities it left. */
type Attempt = { error: unknown; made: number };

function attempt(engine: GwenEngine, opts?: Use3DCameraOpts): Attempt {
  const before = engine.getStats().entityCount;
  let error: unknown;
  try {
    use3DCamera(opts);
  } catch (thrown) {
    error = thrown;
  }
  return { error, made: engine.getStats().entityCount - before };
}

/** Is there a camera on the picture of the next frame? */
async function filmed(engine: GwenEngine): Promise<boolean> {
  await engine.advance(1 / 60);
  return engine.inject("cameraManager").get("main") !== undefined;
}

describe("use3DCamera with no camera-core", () => {
  /** Each place of a level, and the way it runs `film`. */
  const places: Record<string, (film: () => void) => void> = {
    "the scene factory": (film) => film(),
    onEnter: (film) => onEnter(film),
    "a system of the scene": (film) => useSystem(defineSystem("LevelFilming", film)()),
    "an actor of the scene": (film) => {
      const hero = useActor(defineActor("FilmingHero", definePrefab([]), film));
      onEnter(() => void hero.spawn());
    },
  };

  it.each(Object.keys(places))("throws at the call in %s, before any entity", async (place) => {
    const engine = await open();
    const seen: Attempt[] = [];

    await play(engine, () => places[place]?.(() => seen.push(attempt(engine))));

    expect(seen).toEqual([{ error: expect.objectContaining(REFUSED), made: 0 }]);
  });

  it("throws at the call in a system installed on a running engine", async () => {
    const engine = await open();
    await play(engine);
    const seen: Attempt[] = [];

    await engine.use(defineSystem("LateFilming", () => void seen.push(attempt(engine)))());

    expect(seen).toEqual([{ error: expect.objectContaining(REFUSED), made: 0 }]);
  });

  it("refuses the start when a system made the camera and camera-core never came", async () => {
    const engine = await open();
    await engine.use(Filming());

    expect(await failure(() => play(engine))).toMatchObject(REFUSED);
  });

  it("refuses the start when that system is itself named CameraSystem", async () => {
    const engine = await open();
    await engine.use(defineSystem("CameraSystem", () => void use3DCamera())());

    expect(await failure(() => play(engine))).toMatchObject(REFUSED);
  });

  it("starts when the call failed and made no camera", async () => {
    const engine = await open();
    const seen: Attempt[] = [];
    const film = (): void => void seen.push(attempt(engine, { clock: invalidClock("fast") }));
    await engine.use(defineSystem("NotFilming", film)());

    expect(seen).toMatchObject([{ error: { code: "CAMERA:INVALID_CLOCK" }, made: 0 }]);
    expect(await failure(() => play(engine))).toBeUndefined();
  });

  it("refuses the start when that name kept the system of camera-core out", async () => {
    const engine = await open();
    await engine.use(defineSystem("CameraSystem", () => void use3DCamera())());
    await engine.use(CameraCorePlugin());

    expect(await failure(() => play(engine))).toMatchObject({
      code: "CORE:PLUGIN_NOT_FOUND",
      message: expect.stringMatching(
        /use3DCamera\(\)[^]*took the name "CameraSystem"[^]*another name/,
      ),
    });
  });

  it("starts when the call failed outside any scope", async () => {
    const engine = await open();

    const error = await failure(() => engine.run(() => use3DCamera()));

    expect(error).toMatchObject({ code: "CORE:OUTSIDE_CLEANUP_CONTEXT" });
    expect(await failure(() => play(engine))).toBeUndefined();
  });

  it("starts when the system that made the camera left before the start", async () => {
    const engine = await open();
    await engine.use(Filming());
    await engine.unuse("Filming");

    expect(await failure(() => play(engine))).toBeUndefined();
  });

  it("answers for its own engine when another one has camera-core", async () => {
    const other = await open();
    await other.use(CameraCorePlugin());
    const engine = await open();

    expect(await failure(() => play(engine, () => void use3DCamera()))).toMatchObject(REFUSED);
    expect(await failure(() => play(other, () => void use3DCamera()))).toBeUndefined();
  });
});

describe("use3DCamera is not refused by mistake", () => {
  it("in a system installed before camera-core", async () => {
    const engine = await open();
    await engine.use(Filming());
    await engine.use(CameraCorePlugin());
    await engine.use(Camera3DPlugin());
    await play(engine);

    expect(await filmed(engine)).toBe(true);
  });

  it("in a scene started while camera-core is in its setup", async () => {
    const engine = await open();
    const installing = engine.use(CameraCorePlugin());
    let finished = true;
    await play(engine, () => {
      finished = engine.getStats().plugins.includes("camera-core");
      use3DCamera();
    });
    await installing;

    expect({ finished, filmed: await filmed(engine) }).toEqual({ finished: false, filmed: true });
  });

  it("in a system of the scene that is itself named CameraSystem", async () => {
    const engine = await open();
    await engine.use(CameraCorePlugin());
    const Own = defineSystem("CameraSystem", () => void use3DCamera());
    await play(engine, () => useSystem(Own()));

    expect(await filmed(engine)).toBe(true);
  });

  it.each([
    ["camera-core and no Camera3DPlugin", CameraCorePlugin],
    ["CameraSystem alone", CameraSystem],
  ])("with %s", async (_name, plugin) => {
    const engine = await open();
    await engine.use(plugin());
    await play(engine, () => void use3DCamera());

    expect(await filmed(engine)).toBe(true);
  });
});
