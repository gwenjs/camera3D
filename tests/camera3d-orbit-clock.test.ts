/**
 * The orbit of a 3D camera runs on the clock of its camera (gwenjs/camera3D#32): the simulation
 * `dt`, or real time for a `clock: "real"` camera. Real engine (real WASM), the real scene runtime.
 */
import { afterEach, describe, expect, it } from "vitest";
import { createRealEngine, startScenes, type RealEngineHandle } from "@gwenjs/core/testing";
import { defineScene, onEnter, useScenes, type SceneFactory } from "#gwen/scene";
import { CameraCorePlugin } from "@gwenjs/camera-core";
import { RenderHostPlugin } from "@gwenjs/renderer-core";
import { Camera3DPlugin } from "../src/plugin.js";
import { use3DCamera } from "../src/use-3d-camera.js";
import type { Camera3DHandle, Use3DCameraOpts } from "../src/types.js";

type Engine = RealEngineHandle["engine"];

const FRAME = 1 / 60;
const ORBIT = { target: { x: 0, y: 0, z: 0 }, radius: 5, elevation: 0, autoRotate: true, speed: 1 };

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
const name = (base: string): string => `${base}Clock${(seq += 1)}`;

/** An engine with scenes and cameras, `scenes` registered and the first entered. */
async function world(scenes: readonly SceneFactory[]) {
  const handle = await createRealEngine({ variant: "light", maxEntities: 64, scenes: true });
  opened.push(handle);
  const { engine } = handle;
  await engine.use(RenderHostPlugin());
  await engine.use(CameraCorePlugin());
  await engine.use(Camera3DPlugin());
  await engine.startExternal();
  await startScenes(
    engine,
    (registry) => scenes.forEach((s) => registry.register(s)),
    scenes[0]?.sceneName,
  );
  return { engine, scenes: engine.run(() => useScenes()) };
}

async function frames(engine: Engine, n: number): Promise<void> {
  for (let frame = 0; frame < n; frame += 1) await engine.advance(FRAME);
}

/** The orbit angle of `camera`: a camera with no orbit fails the test. */
function angle(camera: Camera3DHandle | undefined): number {
  const value = camera?.getOrbitAngle();
  if (value === undefined) throw new Error("the camera has no orbit");
  return value;
}

/** A Game scene whose camera (made with `opts`) orbits, and a modal Pause overlay. */
async function orbitUnderModal(opts: Use3DCameraOpts) {
  let camera: Camera3DHandle | undefined;
  const Game = defineScene(name("Game"), () => {
    camera = use3DCamera({ position: { x: 0, y: 0, z: 5 }, ...opts });
    camera.orbit(ORBIT);
  });
  const Pause = defineScene(name("Pause"), () => {}, { overlay: "modal" });
  const { engine, scenes } = await world([Game, Pause]);
  await frames(engine, 10);
  await scenes.push(Pause.sceneName);
  const before = angle(camera);
  await frames(engine, 60);
  return angle(camera) - before;
}

/** The x of the main view. */
function viewX(engine: Engine): number {
  return engine.inject("cameraManager").get("main")?.worldTransform.position.x ?? Number.NaN;
}

/** The main view, position and rotation: a shake moves one of them. */
function view(engine: Engine): string {
  const transform = engine.inject("cameraManager").get("main")?.worldTransform;
  const { position: p, rotation: r } = transform ?? { position: {}, rotation: {} };
  return JSON.stringify([p, r]);
}

describe("orbit clock", () => {
  it("AC3 under a modal overlay a sim camera's orbit does not turn over 60 frames; a real one turns 1 rad", async () => {
    const sim = await orbitUnderModal({});
    const real = await orbitUnderModal({ clock: "real" });
    expect(sim).toBe(0);
    expect(real).toBeCloseTo(1, 5);
  });

  it("AC3 a camera made by a modal overlay with no clock runs on real time: its orbit turns 1 rad", async () => {
    let camera: Camera3DHandle | undefined;
    const Game = defineScene(name("Game"), () => {});
    const Pause = defineScene(
      name("Pause"),
      () => {
        camera = use3DCamera({ position: { x: 0, y: 0, z: 5 } });
        camera.orbit(ORBIT);
      },
      { overlay: "modal" },
    );
    const { engine, scenes } = await world([Game, Pause]);
    await scenes.push(Pause.sceneName);
    const before = angle(camera);
    await frames(engine, 60);
    expect(angle(camera) - before).toBeCloseTo(1, 5);
  });

  it.each([
    [0.5, 0.5],
    [0, 0],
  ])("AC4 timeScale %s: the orbit turns %s rad in 60 frames of 1/60 s", async (scale, turned) => {
    let camera: Camera3DHandle | undefined;
    const Game = defineScene(name("Game"), () => {
      camera = use3DCamera({ position: { x: 0, y: 0, z: 5 } });
    });
    const { engine } = await world([Game]);
    engine.timeScale = scale;
    camera?.orbit(ORBIT);
    const before = angle(camera);
    await frames(engine, 60);
    expect(angle(camera) - before).toBeCloseTo(turned, 5);
  });

  it("AC4 timeScale 0.5: a 1 s path ends after 2 s of real time and a 1 s shake lasts 2 s", async () => {
    let camera: Camera3DHandle | undefined;
    const Game = defineScene(name("Game"), () => {
      camera = use3DCamera({ position: { x: 0, y: 0, z: 5 } });
    });
    const { engine } = await world([Game]);
    engine.timeScale = 0.5;
    camera?.playPath([{ position: { x: 10, y: 0, z: 5 }, duration: 1 }]);
    await frames(engine, 60);
    const pathAtOneSecond = viewX(engine);
    await frames(engine, 61);
    const pathAtTwoSeconds = viewX(engine);

    const rest = view(engine);
    camera?.shake(1, { decay: 1 });
    let shaking = 0;
    for (let frame = 0; frame < 240; frame += 1) {
      await engine.advance(FRAME);
      if (view(engine) !== rest) shaking += 1;
    }
    expect(pathAtOneSecond).toBeLessThan(10);
    expect(pathAtTwoSeconds).toBe(10);
    // 2 s of real time at 60 fps, give or take the last frame.
    expect(shaking).toBeGreaterThanOrEqual(119);
    expect(shaking).toBeLessThanOrEqual(121);
  });

  it.each([true, false])(
    "AC6 a kept scene's orbit is frozen under a pushed scene (camera in the pushed scene: %s)",
    async (cameraInB) => {
      let camera: Camera3DHandle | undefined;
      const A = defineScene(
        name("A"),
        () => {
          camera = use3DCamera({ position: { x: 0, y: 0, z: 5 } });
          onEnter((_payload, info) => {
            if (info?.fresh === true) camera?.orbit(ORBIT);
          });
        },
        { keepAlive: true },
      );
      const B = defineScene(name("B"), () => {
        if (cameraInB) use3DCamera({ position: { x: 9, y: 0, z: 5 } });
      });
      const { engine, scenes } = await world([A, B]);
      await frames(engine, 30);
      await scenes.push(B.sceneName);
      const atSleep = angle(camera);
      await frames(engine, 60);
      await scenes.back();
      const atWake = angle(camera);
      await frames(engine, 60);
      expect(atWake).toBe(atSleep);
      expect(angle(camera) - atWake).toBeCloseTo(1, 5);
    },
  );
});
