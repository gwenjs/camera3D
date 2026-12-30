/**
 * Where a camera on a path looks when the path plays nothing: in a pause, and in a picture with no
 * step. Real engine, camera-core and camera3D: each aim is read in the pushed view.
 */
import { addCameraAdjuster, CameraPath, setCameraPath } from "@gwenjs/camera-core";
import type { Vec3 } from "@gwenjs/math";
import { createEntityId } from "@gwenjs/schema";
import type { GwenEngine } from "#gwen/core";
import { defineActor, definePrefab, useTransform3D } from "#gwen/actor";
import { onUpdate } from "#gwen/system";
import { afterEach, describe, expect, it } from "vitest";
import { Camera3DPlugin } from "../src/plugin.js";
import {
  advanceFrames,
  bootEngine,
  cameraOn,
  stopEngines,
  targetAt,
  viewOf,
} from "./support/cameras.js";

afterEach(stopEngines);

const ORIGIN: Vec3 = { x: 0, y: 0, z: 0 };
/** The camera of each test is at (10, 0, 0): the origin is on one side of it, `BEHIND` on the other. */
const PLACE: Vec3 = { x: 10, y: 0, z: 0 };
const BEHIND: Vec3 = { x: 20, y: 0, z: 0 };
const TO_ORIGIN = 1.5708;
const TO_BEHIND = -1.5708;

/** The yaw of the pushed view, to 4 decimals. */
function yawOf(engine: GwenEngine): number {
  return Number(viewOf(engine).rotation.y.toFixed(4)) + 0;
}

/** The yaw at each of the next `count` steps. */
async function yaws(engine: GwenEngine, count: number): Promise<number[]> {
  const seen: number[] = [];
  for (let step = 0; step < count; step += 1) {
    await advanceFrames(engine, 1);
    seen.push(yawOf(engine));
  }
  return seen;
}

/** A target on the x axis, moved with `x`, in a pause too. */
async function sliderOn(engine: GwenEngine) {
  const place = { x: 0 };
  const Slider = defineActor("PathAimSlider", definePrefab([]), () => {
    const transform = useTransform3D();
    transform.setPosition(place.x, 0, 0);
    onUpdate(() => transform.setPosition(place.x, 0, 0));
  });
  await engine.use(Slider._plugin);
  return { place, id: engine.run(() => Slider._plugin.spawn()) };
}

describe("in a pause, a path under way", () => {
  it("keeps its last aim while its target moves, then aims at the target", async () => {
    const engine = await bootEngine();
    const { place, id } = await sliderOn(engine);
    cameraOn(engine).playPath([
      { position: PLACE, duration: 0, lookAt: id },
      { position: PLACE, duration: 9, lookAt: id },
    ]);
    await advanceFrames(engine, 3);
    engine.time.timeScale = 0;
    place.x = 20;
    expect(await yaws(engine, 5)).toEqual(Array(5).fill(TO_ORIGIN));
    engine.time.timeScale = 1;
    expect(await yaws(engine, 2)).toEqual([TO_BEHIND, TO_BEHIND]);
  });

  it("keeps the aim of the waypoint that it reached, not the next one", async () => {
    const engine = await bootEngine();
    cameraOn(engine).playPath([
      { position: PLACE, duration: 0, lookAt: ORIGIN },
      { position: PLACE, duration: 9, lookAt: BEHIND },
    ]);
    expect(await yaws(engine, 1)).toEqual([TO_ORIGIN]);
    engine.time.timeScale = 0;
    expect(await yaws(engine, 3)).toEqual([TO_ORIGIN, TO_ORIGIN, TO_ORIGIN]);
    engine.time.timeScale = 1;
    expect(await yaws(engine, 1)).toEqual([TO_BEHIND]);
  });

  it("keeps it while the simulation is held too", async () => {
    const engine = await bootEngine();
    cameraOn(engine).playPath([
      { position: PLACE, duration: 0, lookAt: ORIGIN },
      { position: PLACE, duration: 9, lookAt: BEHIND },
    ]);
    await advanceFrames(engine, 1);
    const release = engine.time.holdSimulation("path-aim");
    expect(await yaws(engine, 2)).toEqual([TO_ORIGIN, TO_ORIGIN]);
    release();
    expect(await yaws(engine, 1)).toEqual([TO_BEHIND]);
  });

  it("goes on for a camera on the real clock", async () => {
    const engine = await bootEngine();
    cameraOn(engine, { clock: "real" }).playPath([
      { position: PLACE, duration: 0, lookAt: ORIGIN },
      { position: PLACE, duration: 9, lookAt: BEHIND },
    ]);
    engine.time.timeScale = 0;
    expect(await yaws(engine, 2)).toEqual([TO_ORIGIN, TO_BEHIND]);
  });

  it("wins over the lookAt() of the camera", async () => {
    const engine = await bootEngine();
    const camera = cameraOn(engine, { position: PLACE });
    camera.lookAt(BEHIND);
    camera.playPath([{ position: PLACE, duration: 9, lookAt: ORIGIN }]);
    await advanceFrames(engine, 2);
    engine.time.timeScale = 0;
    expect(await yaws(engine, 3)).toEqual([TO_ORIGIN, TO_ORIGIN, TO_ORIGIN]);
  });

  it("aims at a target that had no pose at the step before the pause", async () => {
    const engine = await bootEngine();
    const target = targetAt(engine, ORIGIN);
    const pause = (): void => {
      engine.time.timeScale = 0;
    };
    cameraOn(engine).playPath(
      [
        { position: PLACE, duration: 0, lookAt: target },
        { position: PLACE, duration: 9, lookAt: BEHIND },
      ],
      { onWaypoint: pause },
    );
    // The first read of a 3D pose in an engine finds none.
    expect(await yaws(engine, 4)).toEqual([0, TO_ORIGIN, TO_ORIGIN, TO_ORIGIN]);
  });

  it("aims once when it is started in the pause, then keeps that aim", async () => {
    const engine = await bootEngine();
    const { place, id } = await sliderOn(engine);
    const camera = cameraOn(engine, { position: PLACE });
    camera.lookAt(id);
    await advanceFrames(engine, 3);
    engine.time.timeScale = 0;
    camera.playPath([{ position: PLACE, duration: 9, lookAt: id }]);
    expect(await yaws(engine, 2)).toEqual([TO_ORIGIN, TO_ORIGIN]);
    place.x = 20;
    expect(await yaws(engine, 3)).toEqual([TO_ORIGIN, TO_ORIGIN, TO_ORIGIN]);
  });

  it("keeps the pitch and the yaw, and the roll of an adjuster before the plugin", async () => {
    const engine = await bootEngine();
    await engine.unuse("@gwenjs/camera3d");
    addCameraAdjuster(engine, "before", (camera) => {
      camera.rotX = 0;
      camera.rotY = 0.5;
      camera.rotZ = 0.25;
    });
    await engine.use(Camera3DPlugin());
    cameraOn(engine, { position: PLACE }).playPath([
      { position: PLACE, duration: 9, lookAt: { x: 0, y: 10, z: 0 } },
    ]);
    await advanceFrames(engine, 2);
    const { rotation } = structuredClone(viewOf(engine));
    expect([rotation.x, rotation.y, rotation.z]).toEqual(
      [Math.PI / 4, Math.PI / 2, 0.25].map((angle) => expect.closeTo(angle, 4)),
    );
    engine.time.timeScale = 0;
    await advanceFrames(engine, 2);
    expect(viewOf(engine).rotation).toEqual(rotation);
  });

  it("shows a setRotation() until the next step", async () => {
    const engine = await bootEngine();
    const camera = cameraOn(engine, { position: PLACE });
    camera.playPath([{ position: PLACE, duration: 9, lookAt: ORIGIN }]);
    await advanceFrames(engine, 2);
    engine.time.timeScale = 0;
    camera.setRotation(0, 0.25, 0);
    expect(await yaws(engine, 2)).toEqual([0.25, 0.25]);
    engine.time.timeScale = 1;
    expect(await yaws(engine, 1)).toEqual([TO_ORIGIN]);
  });

  it("leaves the camera to its lookAt() once its component is removed", async () => {
    const engine = await bootEngine();
    const camera = cameraOn(engine, { position: PLACE });
    camera.lookAt(BEHIND);
    camera.playPath([{ position: PLACE, duration: 9, lookAt: ORIGIN }]);
    await advanceFrames(engine, 2);
    engine.time.timeScale = 0;
    engine.removeComponent(createEntityId(0, 0), CameraPath); // the one entity of this engine
    expect(await yaws(engine, 1)).toEqual([TO_BEHIND]);
  });

  it("tells at once a target that is lost in the pause", async () => {
    const engine = await bootEngine();
    const reasons: string[] = [];
    engine.hooks.hook("camera3d:look-at-lost", ({ reason }) => void reasons.push(reason));
    const target = targetAt(engine, ORIGIN);
    cameraOn(engine).playPath([{ position: PLACE, duration: 9, lookAt: target }]);
    await advanceFrames(engine, 2);
    engine.time.timeScale = 0;
    await advanceFrames(engine, 1);
    engine.destroyEntity(target);
    await advanceFrames(engine, 2);
    expect(reasons).toEqual(["destroyed"]);
  });

  it("does not tell a lost target a second time", async () => {
    const engine = await bootEngine();
    const reasons: string[] = [];
    engine.hooks.hook("camera3d:look-at-lost", ({ reason }) => void reasons.push(reason));
    const target = targetAt(engine, ORIGIN);
    cameraOn(engine, { position: PLACE }).playPath([
      { position: PLACE, duration: 9, lookAt: target },
    ]);
    await advanceFrames(engine, 2);
    engine.destroyEntity(target);
    await advanceFrames(engine, 2);
    engine.time.timeScale = 0;
    await advanceFrames(engine, 3);
    engine.time.timeScale = 1;
    expect(await yaws(engine, 2)).toEqual([TO_ORIGIN, TO_ORIGIN]);
    expect(reasons).toEqual(["destroyed"]);
  });
});

describe("the waypoint of the step", () => {
  it("the last step of a path aims at the point of its last waypoint", async () => {
    const engine = await bootEngine();
    cameraOn(engine).playPath([
      { position: PLACE, duration: 0, lookAt: ORIGIN },
      { position: PLACE, duration: 0, lookAt: BEHIND },
    ]);
    expect(await yaws(engine, 3)).toEqual([TO_ORIGIN, TO_BEHIND, TO_BEHIND]);
  });

  it("the data of a path set again while it plays aims at its first waypoint", async () => {
    const engine = await bootEngine();
    cameraOn(engine);
    const camera = createEntityId(0, 0); // the one entity of this engine
    const waypoints = [
      { position: PLACE, duration: 0, lookAt: ORIGIN },
      { position: PLACE, duration: 9, lookAt: BEHIND },
    ];
    const data = { waypoints, opts: {}, elapsed: 0 };
    const play = (): void => {
      setCameraPath(engine, camera, data);
      engine.addComponent(camera, CameraPath, { index: 0, progress: 0 });
    };
    play();
    expect(await yaws(engine, 2)).toEqual([TO_ORIGIN, TO_BEHIND]);
    const remove = engine.hooks.hook("engine:update", () => {
      remove();
      play();
    });
    expect(await yaws(engine, 2)).toEqual([TO_ORIGIN, TO_BEHIND]);
  });
});

describe("in a picture with no step", () => {
  /** A picture too short for a step of 1/60 s. */
  const picture = (engine: GwenEngine): Promise<void> => engine.advance(1 / 1000);

  it.each(["a point", "an entity"])("a path that did not start aims at %s", async (kind) => {
    const engine = await bootEngine({ physicsHz: 60 });
    const lookAt = kind === "a point" ? ORIGIN : targetAt(engine, ORIGIN);
    cameraOn(engine, { position: PLACE }).playPath([
      { position: { x: 10, y: 0, z: 60 }, duration: 1, lookAt },
    ]);
    await picture(engine);
    expect(viewOf(engine).position).toEqual(PLACE); // no step has run
    expect(yawOf(engine)).toBe(TO_ORIGIN);
  });

  it("a camera shown in the place of another one keeps the aim of its path", async () => {
    const engine = await bootEngine({ physicsHz: 60 });
    const top = cameraOn(engine, { position: ORIGIN, priority: 1 });
    const hidden = cameraOn(engine, { position: PLACE });
    hidden.lookAt(BEHIND);
    hidden.playPath([{ position: PLACE, duration: 9, lookAt: ORIGIN }]);
    const lower = cameraOn(engine, { position: ORIGIN, priority: -1 });
    lower.deactivate();
    await advanceFrames(engine, 3);
    expect(viewOf(engine).position).toEqual(ORIGIN);
    top.deactivate();
    lower.activate(); // a new camera to push: the picture chooses again
    await picture(engine);
    expect(viewOf(engine).position).toEqual(PLACE);
    expect(yawOf(engine)).toBe(TO_ORIGIN);
  });
});
