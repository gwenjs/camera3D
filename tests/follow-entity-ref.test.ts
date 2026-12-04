import { afterEach, describe, expect, it } from "vitest";
import { Camera, CameraCorePlugin, FollowTarget, setCameraViewport } from "@gwenjs/camera-core";
import { unpackEntityId } from "@gwenjs/core";
import type { EntityId, GwenEngine } from "@gwenjs/core";
import { defineActor, definePrefab, useTransform3D } from "@gwenjs/core/actor";
import { createEngine } from "@gwenjs/core/node";
import { RenderHostPlugin } from "@gwenjs/renderer-core";
import { Camera3DPlugin, createCamera3DHandle } from "../src/index.js";

const engines: GwenEngine[] = [];

/** A followed entity: its 3D transform is set to the spawn position. */
const Target = defineActor(
  "camera3d-follow-target",
  definePrefab([]),
  (at: { x: number; y: number; z: number }) => {
    useTransform3D().setPosition(at.x, at.y, at.z);
  },
);

afterEach(async () => {
  while (engines.length > 0) {
    await engines.pop()?.stop();
  }
});

/** An engine with the render host, camera-core and the camera3D plugin. */
async function makePluginEngine(maxEntities = 100): Promise<GwenEngine> {
  const engine = await createEngine({ maxEntities });
  engines.push(engine);
  await engine.use(RenderHostPlugin());
  await engine.use(CameraCorePlugin());
  await engine.use(Camera3DPlugin());
  await engine.use(Target._plugin);
  return engine;
}

function addCamera(engine: GwenEngine, at = { x: 0, y: 0, z: 0 }): EntityId {
  const id = engine.createEntity();
  engine.addComponent(id, Camera, {
    active: 1,
    priority: 0,
    projectionType: 1,
    x: at.x,
    y: at.y,
    z: at.z,
    rotX: 0,
    rotY: 0,
    rotZ: 0,
    zoom: 1,
    fov: Math.PI / 3,
    near: 0.1,
    far: 1000,
  });
  return id;
}

/**
 * A followed entity at `at`. It holds a `Camera` and a 3D transform at the same pose,
 * so a follow reads the same position from either component.
 */
function addTarget(engine: GwenEngine, at = { x: 0, y: 0, z: 0 }): EntityId {
  const id = engine.run(() => Target._plugin.spawn(at));
  engine.addComponent(id, Camera, {
    active: 1,
    priority: 0,
    projectionType: 1,
    x: at.x,
    y: at.y,
    z: at.z,
    rotX: 0,
    rotY: 0,
    rotZ: 0,
    zoom: 1,
    fov: Math.PI / 3,
    near: 0.1,
    far: 1000,
  });
  return id;
}

/** A camera that camera-core moves: only a camera with a viewport is followed. */
function addFollower(engine: GwenEngine): EntityId {
  const id = addCamera(engine);
  setCameraViewport(engine, id, "main");
  return id;
}

function handleOf(engine: GwenEngine, id: EntityId) {
  return createCamera3DHandle(id, engine, engine.logger.child("camera3d:test"));
}

function positionOf(engine: GwenEngine, id: EntityId): [number, number, number] {
  const camera = engine.getComponent(id, Camera);
  return [camera?.x ?? Number.NaN, camera?.y ?? Number.NaN, camera?.z ?? Number.NaN];
}

/** Moves a camera on the x axis, keeping the rest of its Camera component. */
function moveCameraTo(engine: GwenEngine, id: EntityId, x: number): void {
  const camera = engine.getComponent(id, Camera);
  if (camera === undefined) {
    throw new Error(`entity ${id} has no Camera component`);
  }
  engine.addComponent(id, Camera, { ...camera, x });
}

/** Frames a follow needs to reach its target: a hand-added follow reads from the second frame. */
const FRAMES = 5;

async function settle(engine: GwenEngine): Promise<void> {
  for (let frame = 0; frame < FRAMES; frame += 1) {
    await engine.advance(1 / 60);
  }
}

/** A target at (10, 0, 0), seen from a camera at the origin. */
const TARGET_AT = { x: 10, y: 0, z: 0 };

describe("follow handle verbs store the target as an entity reference", () => {
  it("follow(target) stores FollowTarget.entityId as the entity reference of the target", async () => {
    const engine = await makePluginEngine();
    addCamera(engine);
    const target = addCamera(engine, TARGET_AT);
    const camera = addFollower(engine);

    handleOf(engine, camera).follow(target);

    expect(engine.getComponent(camera, FollowTarget)?.entityId).toEqual(unpackEntityId(target));
  });

  it("followThirdPerson(target) stores FollowTarget.entityId as the entity reference of the target", async () => {
    const engine = await makePluginEngine();
    addCamera(engine);
    const target = addCamera(engine, TARGET_AT);
    const camera = addFollower(engine);

    handleOf(engine, camera).followThirdPerson(target);

    expect(engine.getComponent(camera, FollowTarget)?.entityId).toEqual(unpackEntityId(target));
  });

  it("firstPerson(target) stores FollowTarget.entityId as the entity reference of the target", async () => {
    const engine = await makePluginEngine();
    addCamera(engine);
    const target = addCamera(engine, TARGET_AT);
    const camera = addFollower(engine);

    handleOf(engine, camera).firstPerson(target);

    expect(engine.getComponent(camera, FollowTarget)?.entityId).toEqual(unpackEntityId(target));
  });
});

describe("follow handle verbs move the camera onto the target through camera-core", () => {
  it("follow(target, { lerp: 1 }) moves the camera onto the Camera position of its target", async () => {
    const engine = await makePluginEngine();
    addCamera(engine);
    const target = addTarget(engine, TARGET_AT);
    const camera = addFollower(engine);
    handleOf(engine, camera).follow(target, { lerp: 1 });

    await settle(engine);

    expect(positionOf(engine, camera)).toEqual([10, 0, 0]);
  });

  it("follow(target) follows the first entity ever created (index 0, generation 0)", async () => {
    const engine = await makePluginEngine();
    const target = addTarget(engine, TARGET_AT);
    expect(target).toBe(0n);
    const camera = addFollower(engine);
    handleOf(engine, camera).follow(target, { lerp: 1 });

    await settle(engine);

    expect(positionOf(engine, camera)).toEqual([10, 0, 0]);
  });

  it("followThirdPerson(target, { lerp: 1, offset }) places the camera at the target plus the offset", async () => {
    const engine = await makePluginEngine();
    addCamera(engine);
    const target = addTarget(engine, TARGET_AT);
    const camera = addFollower(engine);
    handleOf(engine, camera).followThirdPerson(target, { lerp: 1, offset: { x: 1, y: 4, z: -8 } });

    await settle(engine);

    expect(positionOf(engine, camera)).toEqual([11, 4, -8]);
  });

  it("firstPerson(target) places the camera at the target plus the eye offset", async () => {
    const engine = await makePluginEngine();
    addCamera(engine);
    const target = addTarget(engine, TARGET_AT);
    const camera = addFollower(engine);
    handleOf(engine, camera).firstPerson(target, { eyeOffset: { x: 0, y: 2, z: 0 } });

    await settle(engine);

    expect(positionOf(engine, camera)).toEqual([10, 2, 0]);
  });

  it("follow(target) follows a target created in a recycled slot (generation 1)", async () => {
    const engine = await makePluginEngine();
    const filler = addCamera(engine);
    engine.destroyEntity(filler);
    const target = addTarget(engine, TARGET_AT);
    expect(unpackEntityId(target).generation).toBe(1);
    const camera = addFollower(engine);
    handleOf(engine, camera).follow(target, { lerp: 1 });

    await settle(engine);

    expect(positionOf(engine, camera)).toEqual([10, 0, 0]);
  });

  it("followThirdPerson(target) follows the first entity ever created (index 0, generation 0)", async () => {
    const engine = await makePluginEngine();
    const target = addTarget(engine, TARGET_AT);
    expect(target).toBe(0n);
    const camera = addFollower(engine);
    handleOf(engine, camera).followThirdPerson(target, { lerp: 1, offset: { x: 1, y: 4, z: -8 } });

    await settle(engine);

    expect(positionOf(engine, camera)).toEqual([11, 4, -8]);
  });

  it("followThirdPerson(target) follows a target created in a recycled slot (generation 1)", async () => {
    const engine = await makePluginEngine();
    const filler = addCamera(engine);
    engine.destroyEntity(filler);
    const target = addTarget(engine, TARGET_AT);
    expect(unpackEntityId(target).generation).toBe(1);
    const camera = addFollower(engine);
    handleOf(engine, camera).followThirdPerson(target, { lerp: 1, offset: { x: 1, y: 4, z: -8 } });

    await settle(engine);

    expect(positionOf(engine, camera)).toEqual([11, 4, -8]);
  });

  it("firstPerson(target) follows the first entity ever created (index 0, generation 0)", async () => {
    const engine = await makePluginEngine();
    const target = addTarget(engine, TARGET_AT);
    expect(target).toBe(0n);
    const camera = addFollower(engine);
    handleOf(engine, camera).firstPerson(target, { eyeOffset: { x: 0, y: 2, z: 0 } });

    await settle(engine);

    expect(positionOf(engine, camera)).toEqual([10, 2, 0]);
  });

  it("firstPerson(target) follows a target created in a recycled slot (generation 1)", async () => {
    const engine = await makePluginEngine();
    const filler = addCamera(engine);
    engine.destroyEntity(filler);
    const target = addTarget(engine, TARGET_AT);
    expect(unpackEntityId(target).generation).toBe(1);
    const camera = addFollower(engine);
    handleOf(engine, camera).firstPerson(target, { eyeOffset: { x: 0, y: 2, z: 0 } });

    await settle(engine);

    expect(positionOf(engine, camera)).toEqual([10, 2, 0]);
  });

  it("100 cameras follow one target", async () => {
    const engine = await makePluginEngine(256);
    addCamera(engine);
    const target = addTarget(engine, TARGET_AT);
    const cameras = Array.from({ length: 100 }, () => {
      const camera = addFollower(engine);
      handleOf(engine, camera).follow(target, { lerp: 1 });
      return camera;
    });

    await settle(engine);

    const off = cameras.filter((id) => positionOf(engine, id)[0] !== 10);
    expect(off).toEqual([]);
  });
});

describe("follow handle verbs: targets that are gone", () => {
  it("a destroyed target is no longer followed", async () => {
    const engine = await makePluginEngine();
    addCamera(engine);
    const target = addTarget(engine, TARGET_AT);
    const camera = addFollower(engine);
    handleOf(engine, camera).follow(target, { lerp: 1 });
    await settle(engine);
    expect(positionOf(engine, camera)).toEqual([10, 0, 0]);
    engine.destroyEntity(target);
    moveCameraTo(engine, camera, 5);

    await engine.advance(1 / 60);

    expect(positionOf(engine, camera)).toEqual([5, 0, 0]);
  });

  it("a followed target whose slot was recycled is not followed", async () => {
    const engine = await makePluginEngine();
    addCamera(engine);
    const target = addTarget(engine, TARGET_AT);
    const camera = addFollower(engine);
    handleOf(engine, camera).follow(target, { lerp: 1 });
    await settle(engine);
    expect(positionOf(engine, camera)).toEqual([10, 0, 0]);
    engine.destroyEntity(target);
    const reused = addTarget(engine, { x: 0, y: 0, z: -10 });
    expect(unpackEntityId(reused).index).toBe(unpackEntityId(target).index);
    expect(unpackEntityId(reused).generation).not.toBe(unpackEntityId(target).generation);

    await engine.advance(1 / 60);

    expect(positionOf(engine, camera)).toEqual([10, 0, 0]);
  });
});

describe("follow handle verbs: two engines and re-entry", () => {
  it("two Camera3DPlugin engines with the same entity reference follow their own targets", async () => {
    const engineA = await makePluginEngine();
    const engineB = await makePluginEngine();
    addCamera(engineA);
    addCamera(engineB);
    const ta = addTarget(engineA, TARGET_AT);
    const tb = addTarget(engineB, { x: 0, y: 0, z: -10 });
    expect(ta).toBe(tb);
    const a = addFollower(engineA);
    const b = addFollower(engineB);
    handleOf(engineA, a).follow(ta, { lerp: 1 });
    handleOf(engineB, b).follow(tb, { lerp: 1 });

    await settle(engineA);
    await settle(engineB);

    expect(positionOf(engineA, a)).toEqual([10, 0, 0]);
    expect(positionOf(engineB, b)).toEqual([0, 0, -10]);
  });

  it("follow(target) after follow(other) switches to the new target", async () => {
    const engine = await makePluginEngine();
    addCamera(engine);
    const first = addTarget(engine, TARGET_AT);
    const second = addTarget(engine, { x: 0, y: 0, z: -10 });
    const camera = addFollower(engine);
    handleOf(engine, camera).follow(first, { lerp: 1 });
    await settle(engine);
    expect(positionOf(engine, camera)).toEqual([10, 0, 0]);
    handleOf(engine, camera).follow(second, { lerp: 1 });

    await settle(engine);

    expect(positionOf(engine, camera)).toEqual([0, 0, -10]);
  });
});
