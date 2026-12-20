import { afterEach, describe, expect, it, vi } from "vitest";
import { Camera } from "@gwenjs/camera-core";
import type { EntityId } from "@gwenjs/schema";
import type { GwenEngine } from "#gwen/core";
import type { Camera3DHandle } from "../src/types.js";
import { advanceFrames, bootEngine, cameraOn, stopEngines, viewOf } from "./support/cameras.js";
import { pooledTargets } from "./support/pooled-targets.js";

afterEach(stopEngines);

interface Lost {
  cameraId: EntityId;
  targetId: EntityId;
  reason: "destroyed" | "no-transform" | "dormant";
}

const UP_LEFT = { x: -10, y: 10, z: 0 };
const RIGHT = { x: 10, y: 0, z: 0 };
const FACING_UP_LEFT: [number, number, number] = [Math.PI / 4, Math.PI / 2, 0.3];
const FACING_RIGHT: [number, number, number] = [0, -Math.PI / 2, 0.3];

function watchLost(engine: GwenEngine): Lost[] {
  const lost: Lost[] = [];
  engine.hooks.hook("camera3d:look-at-lost", (event: Lost) => {
    lost.push(event);
  });
  return lost;
}

/** A camera turned to (0.1, 0.2, 0.3), so a look-at that resets the rotation is seen, and its id. */
function turnedCamera(engine: GwenEngine): [Camera3DHandle, EntityId] {
  const before = new Set<EntityId>();
  for (const chunk of engine.createQuery([Camera])) {
    for (let row = 0; row < chunk.count; row += 1) before.add(chunk.entityId(row));
  }
  const camera = cameraOn(engine);
  camera.setRotation(0.1, 0.2, 0.3);
  for (const chunk of engine.createQuery([Camera])) {
    for (let row = 0; row < chunk.count; row += 1) {
      if (!before.has(chunk.entityId(row))) return [camera, chunk.entityId(row)];
    }
  }
  throw new Error("cameraOn made no camera entity");
}

function expectView(engine: GwenEngine, [x, y, z]: [number, number, number]): void {
  const { rotation } = viewOf(engine);
  expect(rotation.x).toBeCloseTo(x, 5);
  expect(rotation.y).toBeCloseTo(y, 5);
  expect(rotation.z).toBeCloseTo(z, 5);
}

describe("camera3d:look-at-lost — a released pooled target", () => {
  // T1
  it("lookAt(entity) of a pooled target fires camera3d:look-at-lost once with reason dormant when the pool releases it, and keeps the rotation", async () => {
    const engine = await bootEngine();
    const lost = watchLost(engine);
    const logged = vi.spyOn(engine.logger, "error");
    const targets = await pooledTargets(engine, 2);
    const [camera, cameraId] = turnedCamera(engine);
    const targetId = targets.acquire(UP_LEFT);
    camera.lookAt(targetId);
    await advanceFrames(engine, 3);
    expectView(engine, FACING_UP_LEFT);

    targets.release(targetId);
    await advanceFrames(engine, 1);
    targets.move(targetId, RIGHT); // a moved parked target must not turn the camera
    await advanceFrames(engine, 10);

    expect(lost).toEqual([{ cameraId, targetId, reason: "dormant" }]);
    expect(logged).not.toHaveBeenCalled();
    expectView(engine, FACING_UP_LEFT);
  });

  // T2
  it("lookAt(entity) turns toward a pooled target again two frames after the pool acquires it, and reports the next release again", async () => {
    const engine = await bootEngine();
    const lost = watchLost(engine);
    const targets = await pooledTargets(engine, 1);
    const [camera, cameraId] = turnedCamera(engine);
    const targetId = targets.acquire(UP_LEFT);
    camera.lookAt(targetId);
    await advanceFrames(engine, 3);
    targets.release(targetId);
    await advanceFrames(engine, 5);
    expect(lost).toEqual([{ cameraId, targetId, reason: "dormant" }]);

    expect(targets.acquire(RIGHT)).toBe(targetId);
    await advanceFrames(engine, 2);
    expectView(engine, FACING_RIGHT);
    targets.release(targetId);
    await advanceFrames(engine, 5);

    expect(lost).toEqual([
      { cameraId, targetId, reason: "dormant" },
      { cameraId, targetId, reason: "dormant" },
    ]);
    expectView(engine, FACING_RIGHT);
  });

  // T3
  it("firstPerson of a pooled target fires camera3d:look-at-lost with reason dormant when the pool releases it, and keeps the rotation", async () => {
    const engine = await bootEngine();
    const lost = watchLost(engine);
    const targets = await pooledTargets(engine, 2);
    const [camera, cameraId] = turnedCamera(engine);
    const targetId = targets.acquire({ x: 0, y: 0, z: 0 });
    camera.firstPerson(targetId);
    await advanceFrames(engine, 3);
    expectView(engine, [0, 0, 0]);

    targets.release(targetId);
    await advanceFrames(engine, 6);

    expect(lost).toEqual([{ cameraId, targetId, reason: "dormant" }]);
    expectView(engine, [0, 0, 0]);
  });

  // T4
  it("a path waypoint lookAt entity that is a released pooled target fires camera3d:look-at-lost once with reason dormant, and keeps the rotation", async () => {
    const engine = await bootEngine();
    const lost = watchLost(engine);
    const targets = await pooledTargets(engine, 2);
    const [camera, cameraId] = turnedCamera(engine);
    const targetId = targets.acquire(UP_LEFT);
    camera.playPath([{ position: { x: 0, y: 0, z: 0 }, lookAt: targetId, duration: 10 }]);
    await advanceFrames(engine, 3);
    expectView(engine, FACING_UP_LEFT);

    targets.release(targetId);
    await advanceFrames(engine, 6);

    expect(lost).toEqual([{ cameraId, targetId, reason: "dormant" }]);
    expectView(engine, FACING_UP_LEFT);
  });

  // T5
  it("a pooled target that is released and then destroyed is reported once, as dormant", async () => {
    const engine = await bootEngine();
    const lost = watchLost(engine);
    const targets = await pooledTargets(engine, 2);
    const [camera, cameraId] = turnedCamera(engine);
    const targetId = targets.acquire(UP_LEFT);
    camera.lookAt(targetId);
    await advanceFrames(engine, 3);

    targets.release(targetId);
    await advanceFrames(engine, 4);
    engine.destroyEntity(targetId);
    await advanceFrames(engine, 4);

    expect(lost).toEqual([{ cameraId, targetId, reason: "dormant" }]);
  });

  // T6
  it("lookAt(entity) of an already released pooled target fires camera3d:look-at-lost with reason dormant on its first frames, and keeps the rotation", async () => {
    const engine = await bootEngine();
    const lost = watchLost(engine);
    const targets = await pooledTargets(engine, 2);
    const [camera, cameraId] = turnedCamera(engine);
    const targetId = targets.acquire(UP_LEFT);
    targets.release(targetId);
    await advanceFrames(engine, 2);

    camera.lookAt(targetId);
    await advanceFrames(engine, 5);

    expect(lost).toEqual([{ cameraId, targetId, reason: "dormant" }]);
    expectView(engine, [0.1, 0.2, 0.3]);
  });

  // T7
  it("two engines report a released pooled target for their own camera only", async () => {
    const first = await bootEngine();
    const second = await bootEngine();
    const firstLost = watchLost(first);
    const secondLost = watchLost(second);
    const firstTargets = await pooledTargets(first, 1);
    const secondTargets = await pooledTargets(second, 1);
    const [firstCamera, firstCameraId] = turnedCamera(first);
    const [secondCamera] = turnedCamera(second);
    const firstTarget = firstTargets.acquire(UP_LEFT);
    secondCamera.lookAt(secondTargets.acquire(UP_LEFT));
    firstCamera.lookAt(firstTarget);
    await advanceFrames(first, 3);
    await advanceFrames(second, 3);

    firstTargets.release(firstTarget);
    await advanceFrames(first, 5);
    await advanceFrames(second, 5);

    expect(firstLost).toEqual([
      { cameraId: firstCameraId, targetId: firstTarget, reason: "dormant" },
    ]);
    expect(secondLost).toEqual([]);
  });
});
