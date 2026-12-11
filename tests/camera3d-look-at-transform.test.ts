import { Camera, CameraFollowTargetNoTransformError } from "@gwenjs/camera-core";
import type { EntityId } from "@gwenjs/schema";
import type { GwenEngine } from "#gwen/core";
import { quatFromEuler } from "@gwenjs/math";
import { afterEach, describe, expect, it, vi } from "vitest";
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

/** The rotation `turnedCamera` sets. */
const TURNED: [number, number, number] = [0.1, 0.2, 0.3];

interface Lost {
  cameraId: EntityId;
  targetId: EntityId;
  reason: "destroyed" | "no-transform" | "dormant";
}

/** Every `camera3d:look-at-lost` of the engine, in order. */
function watchLost(engine: GwenEngine): Lost[] {
  const lost: Lost[] = [];
  engine.hooks.hook("camera3d:look-at-lost", (event: Lost) => {
    lost.push(event);
  });
  return lost;
}

/** The ids of every entity of `engine` that holds a `Camera`. */
function cameraIds(engine: GwenEngine): EntityId[] {
  const ids: EntityId[] = [];
  for (const chunk of engine.createQuery([Camera])) {
    for (let row = 0; row < chunk.count; row += 1) ids.push(chunk.entityId(row));
  }
  return ids;
}

/** A `turnedCamera` and the id of the camera entity it made. */
function cameraWithId(engine: GwenEngine, opts?: Use3DCameraOpts): [Camera3DHandle, EntityId] {
  const before = cameraIds(engine);
  const camera = turnedCamera(engine, opts);
  const id = cameraIds(engine).find((each) => !before.includes(each));
  if (id === undefined) throw new Error("cameraOn made no camera entity");
  return [camera, id];
}

/** The `CAMERA:FOLLOW_TARGET_NO_TRANSFORM` log line of `cameraId` looking at `targetId`. */
function noTransformLog(cameraId: EntityId, targetId: EntityId): [string, { code: string }] {
  const error = new CameraFollowTargetNoTransformError(cameraId, targetId, "3d");
  return [error.message, { code: "CAMERA:FOLLOW_TARGET_NO_TRANSFORM" }];
}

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

  it("lookAt(entity) keeps the last rotation when its target is destroyed or has no 3D transform, and logs only the target with no 3D transform", async () => {
    const engine = await bootEngine();
    const errors: unknown[] = [];
    engine.errors.on((event) => {
      if (event.level === "error" || event.level === "fatal") errors.push(event);
    });
    const logged = vi.spyOn(engine.logger, "error");
    const [camera, cameraId] = cameraWithId(engine);
    const target = targetAt(engine, UP_LEFT);
    camera.lookAt(target);
    await advanceFrames(engine, 3);
    expectView(engine, FACING_UP_LEFT);

    engine.destroyEntity(target);
    await advanceFrames(engine, 3);
    expectView(engine, FACING_UP_LEFT);
    const bare = engine.createEntity();
    camera.lookAt(bare);
    await advanceFrames(engine, 3);

    expectView(engine, FACING_UP_LEFT);
    expect(logged.mock.calls).toEqual([noTransformLog(cameraId, bare)]);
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

describe("camera3d:look-at-lost", () => {
  it("lookAt(entity) of an entity with no 3D transform logs CAMERA:FOLLOW_TARGET_NO_TRANSFORM and fires camera3d:look-at-lost once", async () => {
    const engine = await bootEngine();
    const lost = watchLost(engine);
    const logged = vi.spyOn(engine.logger, "error");
    const [camera, cameraId] = cameraWithId(engine);
    const targetId = engine.createEntity();

    camera.lookAt(targetId);
    await advanceFrames(engine, 10);

    expect(lost).toEqual([{ cameraId, targetId, reason: "no-transform" }]);
    expect(logged.mock.calls).toEqual([noTransformLog(cameraId, targetId)]);
    expectView(engine, TURNED);
  });

  it("lookAt(entity) fires camera3d:look-at-lost once with reason destroyed when its target is destroyed, and keeps the rotation", async () => {
    const engine = await bootEngine();
    const lost = watchLost(engine);
    const logged = vi.spyOn(engine.logger, "error");
    const [camera, cameraId] = cameraWithId(engine);
    const targetId = targetAt(engine, UP_LEFT);
    camera.lookAt(targetId);
    await advanceFrames(engine, 3);
    expectView(engine, FACING_UP_LEFT);

    engine.destroyEntity(targetId);
    await advanceFrames(engine, 10);

    expect(lost).toEqual([{ cameraId, targetId, reason: "destroyed" }]);
    expect(logged).not.toHaveBeenCalled();
    expectView(engine, FACING_UP_LEFT);
  });

  it("lookAt(entity) on an orthographic camera fires camera3d:look-at-lost once with reason destroyed and keeps the rotation", async () => {
    const engine = await bootEngine();
    const lost = watchLost(engine);
    const [camera, cameraId] = cameraWithId(engine, ORTHOGRAPHIC);
    const targetId = targetAt(engine, UP_LEFT);
    camera.lookAt(targetId);
    await advanceFrames(engine, 3);
    expectView(engine, FACING_UP_LEFT);

    engine.destroyEntity(targetId);
    await advanceFrames(engine, 10);

    expect(lost).toEqual([{ cameraId, targetId, reason: "destroyed" }]);
    expectView(engine, FACING_UP_LEFT);
  });

  it("two cameras that look at one destroyed target each fire camera3d:look-at-lost once", async () => {
    const engine = await bootEngine();
    const lost = watchLost(engine);
    const [first, firstId] = cameraWithId(engine);
    const [second, secondId] = cameraWithId(engine);
    const targetId = targetAt(engine, UP_LEFT);
    first.lookAt(targetId);
    second.lookAt(targetId);
    await advanceFrames(engine, 3);
    expectView(engine, FACING_UP_LEFT);

    engine.destroyEntity(targetId);
    await advanceFrames(engine, 5);

    expect(lost).toHaveLength(2);
    expect(lost).toEqual(
      expect.arrayContaining([
        { cameraId: firstId, targetId, reason: "destroyed" },
        { cameraId: secondId, targetId, reason: "destroyed" },
      ]),
    );
    expectView(engine, FACING_UP_LEFT);
  });

  it("lookAt(entity) moved to a live target turns toward it, and the loss of that target fires again", async () => {
    const engine = await bootEngine();
    const lost = watchLost(engine);
    const [camera, cameraId] = cameraWithId(engine);
    const first = engine.createEntity();
    const second = targetAt(engine, UP_LEFT);
    camera.lookAt(first);
    await advanceFrames(engine, 3);

    camera.lookAt(second);
    await advanceFrames(engine, 3);
    expectView(engine, FACING_UP_LEFT);
    engine.destroyEntity(second);
    await advanceFrames(engine, 3);
    // Straight from one lost target to another: the second loss is told too.
    camera.lookAt(first);
    await advanceFrames(engine, 3);

    expect(lost).toEqual([
      { cameraId, targetId: first, reason: "no-transform" },
      { cameraId, targetId: second, reason: "destroyed" },
      { cameraId, targetId: first, reason: "no-transform" },
    ]);
    expectView(engine, FACING_UP_LEFT);
  });

  it("lookAt(entity) of a target with no transform fires again when the camera looks away and then back at it", async () => {
    const engine = await bootEngine();
    const lost = watchLost(engine);
    const [camera, cameraId] = cameraWithId(engine);
    const targetId = engine.createEntity();
    camera.lookAt(targetId);
    await advanceFrames(engine, 3);

    camera.lookAt(UP_LEFT);
    await advanceFrames(engine, 3);
    expectView(engine, FACING_UP_LEFT);
    camera.lookAt(targetId);
    await advanceFrames(engine, 3);

    expect(lost).toEqual([
      { cameraId, targetId, reason: "no-transform" },
      { cameraId, targetId, reason: "no-transform" },
    ]);
    expectView(engine, FACING_UP_LEFT);
  });

  it("the no-transform log fires once, not every frame", async () => {
    const engine = await bootEngine();
    const lost = watchLost(engine);
    const logged = vi.spyOn(engine.logger, "error");
    const [camera, cameraId] = cameraWithId(engine);
    const targetId = engine.createEntity();
    camera.lookAt(targetId);
    await advanceFrames(engine, 10);

    // The same target, now destroyed: already told for this camera.
    engine.destroyEntity(targetId);
    await advanceFrames(engine, 10);

    expect(logged.mock.calls).toEqual([noTransformLog(cameraId, targetId)]);
    expect(lost).toEqual([{ cameraId, targetId, reason: "no-transform" }]);
    expectView(engine, TURNED);
  });

  it("lookAt(entity) of a target spawned this frame turns the view and fires no camera3d:look-at-lost", async () => {
    const engine = await bootEngine();
    const lost = watchLost(engine);
    // A second camera, below the first in priority, on an entity with no transform: its one
    // payload shows the hook is heard.
    const [witness, witnessId] = cameraWithId(engine, { priority: -1 });
    const bare = engine.createEntity();
    witness.lookAt(bare);
    const [camera] = cameraWithId(engine);

    camera.lookAt(targetAt(engine, UP_LEFT));
    await advanceFrames(engine, 3);

    expectView(engine, FACING_UP_LEFT);
    expect(lost).toEqual([{ cameraId: witnessId, targetId: bare, reason: "no-transform" }]);
  });

  it("firstPerson of a destroyed target fires camera3d:look-at-lost once", async () => {
    const engine = await bootEngine();
    const lost = watchLost(engine);
    const [camera, cameraId] = cameraWithId(engine);
    const targetId = targetAt(engine, { x: 0, y: 0, z: 0 }, quatFromEuler(0.25, 0.5, 0.75));
    camera.firstPerson(targetId);
    await advanceFrames(engine, 3);
    expectView(engine, [0.25, 0.5, 0.75]);

    engine.destroyEntity(targetId);
    await advanceFrames(engine, 10);

    expect(lost).toEqual([{ cameraId, targetId, reason: "destroyed" }]);
    expectView(engine, [0.25, 0.5, 0.75]);
  });

  it("a path waypoint lookAt entity with no 3D transform fires camera3d:look-at-lost once", async () => {
    const engine = await bootEngine();
    const lost = watchLost(engine);
    const [camera, cameraId] = cameraWithId(engine);
    const targetId = engine.createEntity();

    camera.playPath([{ position: { x: 0, y: 0, z: 0 }, lookAt: targetId, duration: 10 }]);
    await advanceFrames(engine, 10);

    expect(lost).toEqual([{ cameraId, targetId, reason: "no-transform" }]);
    expectView(engine, TURNED);
  });

  it("a camera whose lookAt entity and path waypoint lookAt entity are both lost fires camera3d:look-at-lost once for each", async () => {
    const engine = await bootEngine();
    const lost = watchLost(engine);
    const logged = vi.spyOn(engine.logger, "error");
    const [camera, cameraId] = cameraWithId(engine);
    const lookAtId = engine.createEntity();
    const pathId = engine.createEntity();

    // playPath keeps the LookAtTarget: the camera holds both targets.
    camera.lookAt(lookAtId);
    camera.playPath([{ position: { x: 0, y: 0, z: 0 }, lookAt: pathId, duration: 10 }]);
    await advanceFrames(engine, 10);

    expect(lost).toEqual([
      { cameraId, targetId: lookAtId, reason: "no-transform" },
      { cameraId, targetId: pathId, reason: "no-transform" },
    ]);
    expect(logged.mock.calls).toEqual([
      noTransformLog(cameraId, lookAtId),
      noTransformLog(cameraId, pathId),
    ]);
    expectView(engine, TURNED);
  });

  it("a path waypoint lookAt entity with no 3D transform fires again when the path looks away and then back at it", async () => {
    const engine = await bootEngine();
    const lost = watchLost(engine);
    const [camera, cameraId] = cameraWithId(engine);
    const targetId = engine.createEntity();
    const origin = { x: 0, y: 0, z: 0 };

    // Each playPath replaces the waypoints of the camera.
    camera.playPath([{ position: origin, lookAt: targetId, duration: 10 }]);
    await advanceFrames(engine, 3);
    expectView(engine, TURNED);
    camera.playPath([{ position: origin, lookAt: UP_LEFT, duration: 10 }]);
    await advanceFrames(engine, 3);
    expectView(engine, FACING_UP_LEFT);
    camera.playPath([{ position: origin, lookAt: targetId, duration: 10 }]);
    await advanceFrames(engine, 3);

    expect(lost).toEqual([
      { cameraId, targetId, reason: "no-transform" },
      { cameraId, targetId, reason: "no-transform" },
    ]);
    expectView(engine, FACING_UP_LEFT);
  });
});
