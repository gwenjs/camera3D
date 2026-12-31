import { afterEach, describe, expect, it } from "vitest";
import { Camera, getCameraFollow } from "@gwenjs/camera-core";
import type { EntityId } from "@gwenjs/schema";
import type { GwenEngine } from "#gwen/core";
import type { Camera3DHandle } from "../src/types.js";
import { LookAtTarget } from "../src/components.js";
import {
  advanceFrames,
  bootEngine,
  cameraOn,
  stopEngines,
  targetAt,
  viewOf,
} from "./support/cameras.js";
import { there } from "./support/there.js";

afterEach(stopEngines);

/** The rendered view of `main` after `frames` steps, as `[x, y, z]`. */
async function viewAfter(engine: GwenEngine, frames = 5): Promise<[number, number, number]> {
  await advanceFrames(engine, frames);
  const { position } = viewOf(engine);
  return [position.x, position.y, position.z];
}

function expectNear(actual: readonly number[], expected: readonly number[]): void {
  expect(actual).toHaveLength(expected.length);
  expected.forEach((value, axis) => expect(actual[axis]).toBeCloseTo(value, 4));
}

/** The id of the only camera of `engine`. */
function onlyCameraId(engine: GwenEngine): EntityId {
  const ids = [...engine.createLiveQuery([Camera])].map((camera) => camera.id);
  expect(ids).toHaveLength(1);
  return there(ids[0], "the camera");
}

/**
 * Sets a look-at, then an orbit (each one removes the other), and checks that `throwingCall`
 * throws CAMERA:FOLLOW_TARGET_DEAD and keeps each of them. A fresh camera has neither.
 */
async function expectThrowKeepsLookAtAndOrbit(
  throwingCall: (camera: Camera3DHandle, dead: EntityId) => void,
): Promise<void> {
  const engine = await bootEngine();
  const camera = cameraOn(engine);
  const cameraId = onlyCameraId(engine);
  const dead = targetAt(engine, { x: 9, y: 9, z: 9 });
  engine.destroyEntity(dead);
  const dies = expect.objectContaining({ code: "CAMERA:FOLLOW_TARGET_DEAD" });

  camera.lookAt({ x: 7, y: 8, z: -9 });
  expect(() => throwingCall(camera, dead)).toThrow(dies);
  const lookAt = engine.getComponent(cameraId, LookAtTarget);
  expectNear(
    [lookAt?.fixedX ?? Number.NaN, lookAt?.fixedY ?? Number.NaN, lookAt?.fixedZ ?? Number.NaN],
    [7, 8, -9],
  );

  camera.orbit({ target: { x: 0, y: 0, z: 0 }, radius: 5, speed: 0, elevation: 0, angle: 0.5 });
  expect(() => throwingCall(camera, dead)).toThrow(dies);
  expect(camera.getOrbitAngle()).toBeCloseTo(0.5, 5);
}

describe("camera3D follow through the camera-core verbs", () => {
  it("followThirdPerson puts the camera behind a target that faces -Z: the default offset is (0, 3, 6)", async () => {
    const engine = await bootEngine();
    const camera = cameraOn(engine);
    const target = targetAt(engine, { x: 0, y: 0, z: 0 });

    camera.followThirdPerson(target, { lerp: 1 });

    expectNear(await viewAfter(engine), [0, 3, 6]);
  });

  it("followThirdPerson stays behind the target after a quarter turn: the camera goes to its +X side", async () => {
    const engine = await bootEngine();
    const camera = cameraOn(engine);
    const target = targetAt(engine, { x: 10, y: 0, z: 0 }, Math.PI / 2);

    camera.followThirdPerson(target, { lerp: 1 });

    expectNear(await viewAfter(engine), [16, 3, 0]);
  });

  it("followThirdPerson with offsetSpace world keeps the default offset on the world axes", async () => {
    const engine = await bootEngine();
    const camera = cameraOn(engine);
    const target = targetAt(engine, { x: 10, y: 0, z: 0 }, Math.PI / 2);

    camera.followThirdPerson(target, { lerp: 1, offsetSpace: "world" });

    expectNear(await viewAfter(engine), [10, 3, 6]);
  });

  it("follow with offsetSpace heading turns the offset with the target: (0, 0, 6) behind a target turned by PI is at z -6", async () => {
    const engine = await bootEngine();
    const camera = cameraOn(engine);
    const target = targetAt(engine, { x: 0, y: 0, z: 0 }, Math.PI);

    camera.follow(target, { lerp: 1, offset: { x: 0, y: 0, z: 6 }, offsetSpace: "heading" });

    expectNear(await viewAfter(engine), [0, 0, -6]);
  });

  it("follow keeps its offset on the world axes by default: (0, 0, 6) from a target turned by PI is at z 6", async () => {
    const engine = await bootEngine();
    const camera = cameraOn(engine);
    const target = targetAt(engine, { x: 0, y: 0, z: 0 }, Math.PI);

    camera.follow(target, { lerp: 1, offset: { x: 0, y: 0, z: 6 } });

    expectNear(await viewAfter(engine), [0, 0, 6]);
  });

  it("firstPerson places the eye at the target position plus the eye offset turned with its heading", async () => {
    const engine = await bootEngine();
    const camera = cameraOn(engine);
    const target = targetAt(engine, { x: 10, y: 0, z: 0 }, Math.PI / 2);

    camera.firstPerson(target, { eyeOffset: { x: 0.5, y: 1.7, z: 0 } });

    expectNear(await viewAfter(engine), [10, 1.7, -0.5]);
  });

  it("follow of a destroyed entity throws CAMERA:FOLLOW_TARGET_DEAD", async () => {
    const engine = await bootEngine();
    const camera = cameraOn(engine);
    const dead = targetAt(engine, { x: 1, y: 2, z: 3 });
    engine.destroyEntity(dead);

    expect(() => camera.follow(dead)).toThrow(
      expect.objectContaining({
        code: "CAMERA:FOLLOW_TARGET_DEAD",
        message: expect.stringContaining(`Cannot follow entity ${dead}: it is not alive.`),
      }),
    );
  });

  it("follow of an entity with no 3D transform throws CAMERA:FOLLOW_TARGET_NO_TRANSFORM", async () => {
    const engine = await bootEngine();
    const camera = cameraOn(engine);
    const bare = engine.createEntity();

    expect(() => camera.follow(bare)).toThrow(
      expect.objectContaining({
        code: "CAMERA:FOLLOW_TARGET_NO_TRANSFORM",
        message: expect.stringContaining(`cannot follow entity ${bare}: it has no 3D transform.`),
      }),
    );
  });

  it("follow rejects a lerp above 1 with CAMERA:INVALID_FOLLOW_OPTIONS and accepts 1", async () => {
    const engine = await bootEngine();
    const camera = cameraOn(engine);
    const target = targetAt(engine, { x: 4, y: 5, z: 6 });

    expect(() => camera.follow(target, { lerp: 1.0001 })).toThrow(
      expect.objectContaining({ code: "CAMERA:INVALID_FOLLOW_OPTIONS" }),
    );
    camera.follow(target, { lerp: 1 });

    expectNear(await viewAfter(engine), [4, 5, 6]);
  });

  it("a follow that throws leaves the follow of the camera as it was", async () => {
    const engine = await bootEngine();
    const camera = cameraOn(engine);
    const live = targetAt(engine, { x: 4, y: 5, z: 6 });
    const dead = targetAt(engine, { x: 9, y: 9, z: 9 });
    engine.destroyEntity(dead);
    camera.follow(live, { lerp: 1, offset: { x: 1, y: 0, z: 0 } });

    expect(() => camera.follow(dead, { lerp: 1 })).toThrow(
      expect.objectContaining({ code: "CAMERA:FOLLOW_TARGET_DEAD" }),
    );

    expectNear(await viewAfter(engine), [5, 5, 6]);
  });

  it("followThirdPerson and firstPerson of a destroyed entity throw and leave no follow and no look-at", async () => {
    const engine = await bootEngine();
    const camera = cameraOn(engine);
    const cameraId = onlyCameraId(engine);
    const dead = targetAt(engine, { x: 9, y: 9, z: 9 });
    engine.destroyEntity(dead);

    expect(() => camera.followThirdPerson(dead, { lookAt: dead })).toThrow(
      expect.objectContaining({ code: "CAMERA:FOLLOW_TARGET_DEAD" }),
    );
    expect(() => camera.firstPerson(dead)).toThrow(
      expect.objectContaining({ code: "CAMERA:FOLLOW_TARGET_DEAD" }),
    );

    expect(getCameraFollow(engine, cameraId)).toBeUndefined();
    expect(engine.hasComponent(cameraId, LookAtTarget)).toBe(false);
  });

  it("followThirdPerson of a destroyed entity keeps the orbit of the camera", async () => {
    const engine = await bootEngine();
    const camera = cameraOn(engine);
    const dead = targetAt(engine, { x: 9, y: 9, z: 9 });
    engine.destroyEntity(dead);
    camera.orbit({ target: { x: 0, y: 0, z: 0 }, radius: 5, speed: 0, elevation: 0, angle: 0.5 });

    expect(() => camera.followThirdPerson(dead)).toThrow(
      expect.objectContaining({ code: "CAMERA:FOLLOW_TARGET_DEAD" }),
    );

    expect(camera.getOrbitAngle()).toBeCloseTo(0.5, 5);
  });

  it("a follow of a destroyed entity keeps the look-at and the orbit set before it", async () => {
    await expectThrowKeepsLookAtAndOrbit((camera, dead) => camera.follow(dead));
  });

  it("a followThirdPerson of a destroyed entity with no lookAt option keeps the look-at and the orbit set before it", async () => {
    await expectThrowKeepsLookAtAndOrbit((camera, dead) => camera.followThirdPerson(dead));
  });

  it("a firstPerson of a destroyed entity keeps the look-at and the orbit set before it", async () => {
    await expectThrowKeepsLookAtAndOrbit((camera, dead) => camera.firstPerson(dead));
  });

  it("followThirdPerson on an orthographic camera puts it behind the target at (0, 3, 6), like a perspective one", async () => {
    const engine = await bootEngine();
    const camera = cameraOn(engine, { projection: { type: "orthographic" } });
    const target = targetAt(engine, { x: 2, y: 0, z: -4 });

    camera.followThirdPerson(target, { lerp: 1 });

    expectNear(await viewAfter(engine), [2, 3, 2]);
  });

  it("followThirdPerson eases in with the default lerp 0.08: after one frame the camera is between its start and the goal", async () => {
    const engine = await bootEngine();
    const camera = cameraOn(engine, { position: { x: 0, y: 0, z: 0 } });
    const target = targetAt(engine, { x: 10, y: 0, z: 0 });

    camera.followThirdPerson(target);

    // The goal is (10, 3, 6) and the camera starts at the origin: one 1/60 s step covers 8 %.
    expectNear(await viewAfter(engine, 1), [0.8, 0.24, 0.48]);
  });
});
