/**
 * A camera made by `getCamera3dHandle` belongs to the scope current at the call (gwenjs/camera3D#32).
 * Real engine (real WASM), the real scene runtime (`startScenes`, `defineScene`, `useScenes`).
 */
import { afterEach, describe, expect, it } from "vitest";
import { createRealEngine, startScenes, type RealEngineHandle } from "@gwenjs/core/testing";
import { withCleanup } from "#gwen/core";
import { defineSystem } from "#gwen/system";
import { defineScene, onEnter, useScenes, useSystem, type SceneFactory } from "#gwen/scene";
import { Camera, CameraCorePlugin, CameraErrorCodes } from "@gwenjs/camera-core";
import { RenderHostPlugin } from "@gwenjs/renderer-core";
import { Camera3DPlugin } from "../src/plugin.js";
import { use3DCamera } from "../src/use-3d-camera.js";
import type { Use3DCameraOpts } from "../src/types.js";
import { invalidClock } from "./support/unchecked-clock.js";

type Engine = RealEngineHandle["engine"];

const opened: RealEngineHandle[] = [];
afterEach(async () => {
  let first: unknown;
  for (const handle of opened.splice(0).reverse()) {
    try {
      await handle.dispose();
    } catch (error) {
      first ??= error;
    }
  }
  if (first !== undefined) throw first;
});

let seq = 0;
const name = (base: string): string => `${base}Owner${(seq += 1)}`;

/** An engine with scenes, the render host, camera-core and camera3D, started. */
async function boot(): Promise<Engine> {
  const handle = await createRealEngine({ variant: "light", maxEntities: 64, scenes: true });
  opened.push(handle);
  const { engine } = handle;
  await engine.use(RenderHostPlugin());
  await engine.use(CameraCorePlugin());
  await engine.use(Camera3DPlugin());
  await engine.startExternal();
  return engine;
}

/** Registers `scenes` and enters the first. */
async function enter(engine: Engine, scenes: readonly SceneFactory[]) {
  await startScenes(
    engine,
    (registry) => scenes.forEach((s) => registry.register(s)),
    scenes[0]?.sceneName,
  );
  return engine.run(() => useScenes());
}

/** The live `Camera` entities of `engine`. */
function cameras(engine: Engine): number {
  let count = 0;
  for (const chunk of engine.createQuery([Camera])) count += chunk.count;
  return count;
}

const empty = (): SceneFactory => defineScene(name("Empty"), () => {});

describe("getCamera3dHandle belongs to its scope", () => {
  it("AC1 a Garage scene that calls getCamera3dHandle in onEnter: 1 camera after 3 entries, 0 after leaving", async () => {
    const engine = await boot();
    const Garage = defineScene(name("Garage"), () => {
      onEnter(() => {
        engine.inject("camera3d").getCamera3dHandle({ position: { x: 1, y: 0, z: 5 } });
      });
    });
    const Road = empty();
    const scenes = await enter(engine, [Garage, Road]);
    await engine.advance(1 / 60);
    const counts: number[] = [cameras(engine)];
    for (let entry = 0; entry < 2; entry += 1) {
      await scenes.replace(Road.sceneName);
      await scenes.replace(Garage.sceneName);
      await engine.advance(1 / 60);
      counts.push(cameras(engine));
    }
    await scenes.replace(Road.sceneName);
    await engine.advance(1 / 60);
    counts.push(cameras(engine));
    expect(counts).toEqual([1, 1, 1, 0]);
  });

  // `engine.stop()` destroys no entity one by one: the engine is dropped whole (its entity count
  // still reads 1 after stop, measured). The camera has the engine lifetime, as before #32.
  it("AC2 getCamera3dHandle outside any scope: the camera lives across scene changes", async () => {
    const engine = await boot();
    const handle = engine.inject("camera3d").getCamera3dHandle({ position: { x: 7, y: 0, z: 5 } });
    expect(handle).not.toBeNull();
    const A = empty();
    const B = empty();
    const scenes = await enter(engine, [A, B]);
    await engine.advance(1 / 60);
    const inA = cameras(engine);
    await scenes.replace(B.sceneName);
    await engine.advance(1 / 60);
    const inB = cameras(engine);
    const x = engine.inject("cameraManager").get("main")?.worldTransform.position.x;
    expect([inA, inB, x]).toEqual([1, 1, 7]);
  });

  // Nothing in camera3D frees this camera: core's `engine.stop()` teardown closes the engine's
  // per-engine values, so the camera can no longer be read, moved or stepped.
  it("AC2 getCamera3dHandle outside any scope: the camera is gone at engine.stop, its handle can no longer read or move it", async () => {
    const engine = await boot();
    const handle = engine.inject("camera3d").getCamera3dHandle({ position: { x: 7, y: 0, z: 5 } });
    if (handle === null) throw new Error("getCamera3dHandle returned null");
    handle.orbit({
      target: { x: 0, y: 0, z: 0 },
      radius: 5,
      speed: 1,
      elevation: 0,
      autoRotate: true,
    });
    const A = empty();
    await enter(engine, [A]);
    await engine.advance(1 / 60);
    const live = handle.getOrbitAngle();
    await engine.stop();
    const after = (call: () => unknown): unknown => {
      try {
        return call();
      } catch (error) {
        return error;
      }
    };
    const gone = {
      code: "CORE:ENGINE_DISPOSED",
      message: expect.stringContaining("Cannot create a per-engine value after engine.stop()."),
    };
    expect(live).toBeCloseTo(1 / 60);
    expect({
      read: after(() => handle.getOrbitAngle()),
      move: after(() => handle.setPosition(1, 2, 3)),
    }).toMatchObject({ read: gone, move: gone });
  });

  it.each(["factory", "system"] as const)(
    "AC2 getCamera3dHandle in the scene %s: the camera dies with the scene",
    async (where) => {
      const engine = await boot();
      const make = (): void => {
        engine.inject("camera3d").getCamera3dHandle({ position: { x: 1, y: 0, z: 5 } });
      };
      const Probe = defineSystem(name("Probe"), make);
      const A = defineScene(name("A"), () => {
        if (where === "factory") make();
        else useSystem(Probe());
      });
      const B = empty();
      const scenes = await enter(engine, [A, B]);
      await engine.advance(1 / 60);
      const inA = cameras(engine);
      await scenes.replace(B.sceneName);
      await engine.advance(1 / 60);
      expect([inA, cameras(engine)]).toEqual([1, 0]);
    },
  );
});

describe("a refused clock leaves no camera", () => {
  /** Runs `make` with `{ clock: "fast" }`: the error it throws and the cameras it made. */
  function refused(engine: Engine, make: (opts: Use3DCameraOpts) => unknown) {
    const before = cameras(engine);
    let thrown: unknown;
    try {
      make({ clock: invalidClock("fast") });
    } catch (error) {
      thrown = error;
    }
    return { thrown, made: cameras(engine) - before };
  }

  it.each(["use3DCamera", "getCamera3dHandle"] as const)(
    "AC5 %s({ clock: 'fast' }) throws CAMERA:INVALID_CLOCK in dev and makes no camera",
    async (entry) => {
      const engine = await boot();
      const { thrown, made } =
        entry === "use3DCamera"
          ? refused(engine, (opts) => engine.run(() => withCleanup(() => use3DCamera(opts))))
          : refused(engine, (opts) => engine.inject("camera3d").getCamera3dHandle(opts));
      expect(thrown).toMatchObject({
        code: CameraErrorCodes.INVALID_CLOCK,
        message: expect.stringContaining('clock must be "sim" or "real", got fast.'),
      });
      expect(made).toBe(0);
    },
  );
});
