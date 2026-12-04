import { Camera } from "@gwenjs/camera-core";
import type { GwenEngine } from "@gwenjs/core";
import { quatFromEuler } from "@gwenjs/math";
import { afterEach, describe, expect, it } from "vitest";
import type { Camera3DHandle, Use3DCameraOpts } from "../src/types.js";
import {
  advanceFrames,
  bootEngine,
  cameraOn,
  stopEngines,
  targetAt,
  viewOf,
} from "./support/cameras.js";

afterEach(stopEngines);

const ORTHOGRAPHIC: Use3DCameraOpts = { projection: { type: "orthographic" } };

/** Up and to the left of a camera at the origin: look-at gives pitch pi / 4 and yaw pi / 2. */
const UP_LEFT = { x: -10, y: 10, z: 0 };

/** A camera that already faces (0.1, 0.2, 0.3), so a look-at that resets the rotation is seen. */
function turnedCamera(engine: GwenEngine, opts?: Use3DCameraOpts): Camera3DHandle {
  const camera = cameraOn(engine, opts);
  camera.setRotation(0.1, 0.2, 0.3);
  return camera;
}

/** Pitch, yaw and roll of the rendered view, each to 5 decimals. A look-at keeps the roll. */
function expectView(engine: GwenEngine, [x, y, z]: [number, number, number]): void {
  const { rotation } = viewOf(engine);
  expect(rotation.x).toBeCloseTo(x, 5);
  expect(rotation.y).toBeCloseTo(y, 5);
  expect(rotation.z).toBeCloseTo(z, 5);
}

const FACING_UP_LEFT: [number, number, number] = [Math.PI / 4, Math.PI / 2, 0.3];

describe("camera3D look-at reads the transform of its target", () => {
  it("lookAt(entity) turns the rendered view toward an actor that only has a 3D transform", async () => {
    const engine = await bootEngine();
    const camera = turnedCamera(engine);
    const target = targetAt(engine, UP_LEFT);
    await advanceFrames(engine, 3);

    camera.lookAt(target);
    await advanceFrames(engine, 3);

    expectView(engine, FACING_UP_LEFT);
  });

  it("lookAt(entity) on an orthographic camera turns the rendered view toward an actor that only has a 3D transform", async () => {
    const engine = await bootEngine();
    const camera = turnedCamera(engine, ORTHOGRAPHIC);
    const target = targetAt(engine, UP_LEFT);
    await advanceFrames(engine, 3);

    camera.lookAt(target);
    await advanceFrames(engine, 3);

    expectView(engine, FACING_UP_LEFT);
  });

  it("lookAt(entity) looks at the transform of its target, not at its Camera", async () => {
    const engine = await bootEngine();
    const camera = turnedCamera(engine);
    const target = targetAt(engine, UP_LEFT);
    engine.addComponent(target, Camera, { active: 0, x: 0, y: -10, z: -10 });

    camera.lookAt(target);
    await advanceFrames(engine, 3);

    expectView(engine, FACING_UP_LEFT);
  });

  it("lookAt(entity) of a target spawned this frame turns the view", async () => {
    const engine = await bootEngine();
    const camera = turnedCamera(engine);

    camera.lookAt(targetAt(engine, UP_LEFT));
    await advanceFrames(engine, 3);

    expectView(engine, FACING_UP_LEFT);
  });

  it("lookAt(entity) moved to a live target turns toward it", async () => {
    const engine = await bootEngine();
    const camera = turnedCamera(engine);
    camera.lookAt(targetAt(engine, { x: 10, y: 0, z: 0 }));
    await advanceFrames(engine, 3);

    camera.lookAt(targetAt(engine, UP_LEFT));
    await advanceFrames(engine, 3);

    expectView(engine, FACING_UP_LEFT);
  });

  it("lookAt(entity) keeps the last rotation when its target is destroyed or has no 3D transform, and logs no error", async () => {
    const engine = await bootEngine();
    const errors: unknown[] = [];
    engine.errors.on((event) => {
      if (event.level === "error" || event.level === "fatal") errors.push(event);
    });
    const camera = turnedCamera(engine);
    const target = targetAt(engine, UP_LEFT);
    camera.lookAt(target);
    await advanceFrames(engine, 3);
    expectView(engine, FACING_UP_LEFT);

    engine.destroyEntity(target);
    await advanceFrames(engine, 3);
    expectView(engine, FACING_UP_LEFT);
    camera.lookAt(engine.createEntity());
    await advanceFrames(engine, 3);

    expectView(engine, FACING_UP_LEFT);
    expect(errors).toEqual([]);
  });

  it("firstPerson copies the pitch, yaw and roll of the transform of its target onto the rendered view", async () => {
    const engine = await bootEngine();
    const camera = turnedCamera(engine);
    const target = targetAt(engine, { x: 0, y: 0, z: 0 }, quatFromEuler(0.25, 0.5, 0.75));

    camera.firstPerson(target);
    await advanceFrames(engine, 3);

    expectView(engine, [0.25, 0.5, 0.75]);
  });

  it("firstPerson keeps the last rotation when its target is destroyed", async () => {
    const engine = await bootEngine();
    const camera = turnedCamera(engine);
    const target = targetAt(engine, { x: 0, y: 0, z: 0 }, quatFromEuler(0.25, 0.5, 0.75));
    camera.firstPerson(target);
    await advanceFrames(engine, 3);
    expectView(engine, [0.25, 0.5, 0.75]);

    engine.destroyEntity(target);
    await advanceFrames(engine, 3);

    expectView(engine, [0.25, 0.5, 0.75]);
  });

  it("firstPerson on an orthographic camera copies the pitch, yaw and roll of the transform of its target", async () => {
    const engine = await bootEngine();
    const camera = turnedCamera(engine, ORTHOGRAPHIC);
    const target = targetAt(engine, { x: 0, y: 0, z: 0 }, quatFromEuler(0.25, 0.5, 0.75));

    camera.firstPerson(target);
    await advanceFrames(engine, 3);

    expectView(engine, [0.25, 0.5, 0.75]);
  });

  it("a path waypoint lookAt entity faces the transform of that entity", async () => {
    const engine = await bootEngine();
    const camera = turnedCamera(engine);
    const target = targetAt(engine, UP_LEFT);

    camera.playPath([{ position: { x: 0, y: 0, z: 0 }, lookAt: target, duration: 10 }]);
    await advanceFrames(engine, 3);

    expectView(engine, FACING_UP_LEFT);
  });

  it("a path waypoint lookAt entity keeps the last rotation when that entity is destroyed", async () => {
    const engine = await bootEngine();
    const camera = turnedCamera(engine);
    const target = targetAt(engine, UP_LEFT);
    camera.playPath([{ position: { x: 0, y: 0, z: 0 }, lookAt: target, duration: 10 }]);
    await advanceFrames(engine, 3);
    expectView(engine, FACING_UP_LEFT);

    engine.destroyEntity(target);
    await advanceFrames(engine, 3);

    expectView(engine, FACING_UP_LEFT);
  });
});
