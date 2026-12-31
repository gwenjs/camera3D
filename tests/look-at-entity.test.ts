import { afterEach, describe, expect, it } from "vitest";
import { Camera, CameraCorePlugin, setCameraViewport } from "@gwenjs/camera-core";
import { unpackEntityId } from "@gwenjs/schema";
import type { EntityId } from "@gwenjs/schema";
import type { GwenEngine } from "#gwen/core";
import { createEngine } from "@gwenjs/core/node";
import { RenderHostPlugin } from "@gwenjs/renderer-core";
import { Camera3DExtensionSystem, Camera3DPlugin, createCamera3DHandle } from "../src/index.js";
import { installTargets, targetAt } from "./support/cameras.js";
import { there } from "./support/there.js";

const engines: GwenEngine[] = [];

afterEach(async () => {
  while (engines.length > 0) {
    await engines.pop()?.stop();
  }
});

async function makeEngine(maxEntities = 100): Promise<GwenEngine> {
  const engine = await createEngine({ maxEntities });
  engines.push(engine);
  return engine;
}

/** An engine with the render host, camera-core and the camera3D plugin. */
async function makePluginEngine(): Promise<GwenEngine> {
  const engine = await makeEngine();
  await engine.use(RenderHostPlugin());
  await engine.use(CameraCorePlugin());
  expect(await rejection(engine.use(Camera3DPlugin()))).toBeUndefined();
  await installTargets(engine);
  return engine;
}

/** An engine with the render host, camera-core and `Camera3DExtensionSystem`, without the plugin. */
async function makeSystemEngine(maxEntities = 100): Promise<GwenEngine> {
  const engine = await makeEngine(maxEntities);
  await engine.use(RenderHostPlugin());
  await engine.use(CameraCorePlugin());
  expect(await rejection(engine.use(Camera3DExtensionSystem()))).toBeUndefined();
  await installTargets(engine);
  return engine;
}

/** Resolves to the rejection of `promise`, or `undefined` when it resolves. */
function rejection(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => undefined,
    (error: unknown) => error,
  );
}

interface WatchedEvent {
  level: string;
  code: string;
}

/** Every event of `engine.errors`, in order. */
function watchEvents(engine: GwenEngine): WatchedEvent[] {
  const events: WatchedEvent[] = [];
  engine.errors.on((event) => {
    events.push(event);
  });
  return events;
}

/** The `error` and `fatal` events. */
function failures(events: readonly WatchedEvent[]): WatchedEvent[] {
  return events.filter((event) => event.level === "error" || event.level === "fatal");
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
  setCameraViewport(engine, id, "main"); // camera-core turns the cameras that it pushes
  return id;
}

function handleOf(engine: GwenEngine, id: EntityId) {
  return createCamera3DHandle(id, engine, engine.logger.child("camera3d:test"));
}

/** Pitch, yaw and roll, in radians. */
type Euler = [number, number, number];

/** A camera at the origin that already faces (0.1, 0.2, 0.3), so a look-at that resets it is seen. */
function turnedCamera(engine: GwenEngine): EntityId {
  const id = addCamera(engine);
  handleOf(engine, id).setRotation(0.1, 0.2, 0.3);
  return id;
}

/** Pitch, yaw and roll of `id`, each to 6 decimals. */
function expectRotation(engine: GwenEngine, id: EntityId, [x, y, z]: Euler): void {
  const camera = engine.getComponent(id, Camera);
  expect(camera?.rotX).toBeCloseTo(x, 6);
  expect(camera?.rotY).toBeCloseTo(y, 6);
  expect(camera?.rotZ).toBeCloseTo(z, 6);
}

/** A look-at reads the pose of its target from the second frame; the rest is margin. */
async function settle(engine: GwenEngine): Promise<void> {
  for (let frame = 0; frame < 3; frame += 1) {
    await engine.advance(1 / 60);
  }
}

/** Up and to the right of a camera at the origin. */
const TARGET_AT = { x: 10, y: 10, z: 0 };
/** Seen from a turned camera: pitch pi / 4, yaw -pi / 2 (pi / 2 for (-10, 10, 0)), roll kept. */
const FACING: Euler = [Math.PI / 4, -Math.PI / 2, 0.3];
const FACING_LEFT: Euler = [Math.PI / 4, Math.PI / 2, 0.3];

describe("look-at an entity reference: entity 0", () => {
  it("look-at the first entity ever created (index 0, generation 0) turns the camera toward it, through Camera3DExtensionSystem", async () => {
    const engine = await makeSystemEngine();
    const target = targetAt(engine, TARGET_AT);
    expect(target).toBe(0n);
    const camera = turnedCamera(engine);
    handleOf(engine, camera).lookAt(target);

    await settle(engine);

    expectRotation(engine, camera, FACING);
  });

  it("look-at the first entity ever created (index 0, generation 0) turns the camera toward it, through Camera3DPlugin", async () => {
    const engine = await makePluginEngine();
    const target = targetAt(engine, TARGET_AT);
    expect(target).toBe(0n);
    const camera = turnedCamera(engine);
    handleOf(engine, camera).lookAt(target);

    await settle(engine);

    expectRotation(engine, camera, FACING);
  });
});

describe("look-at an entity reference: targets that are not entity 0", () => {
  // Every guard below creates a filler camera first, so its target is not entity 0 (on the base,
  // `0n` means "no target": a guard on entity 0 would be red for the wrong reason).

  it("look-at an entity through Camera3DPlugin uses the 3D transform of its target", async () => {
    const engine = await makePluginEngine();
    addCamera(engine);
    const target = targetAt(engine, TARGET_AT);
    expect(target).not.toBe(0n);
    const camera = turnedCamera(engine);
    handleOf(engine, camera).lookAt(target);

    await settle(engine);

    expectRotation(engine, camera, FACING);
  });

  it("look-at a target created in a recycled slot (generation 1) turns the camera toward it", async () => {
    const engine = await makeSystemEngine();
    const filler = addCamera(engine);
    engine.destroyEntity(filler);
    const target = targetAt(engine, TARGET_AT);
    expect(unpackEntityId(target).generation).toBe(1);
    const camera = turnedCamera(engine);
    handleOf(engine, camera).lookAt(target);

    await settle(engine);

    expectRotation(engine, camera, FACING);
  });

  it("a look-at target whose slot was recycled is not followed", async () => {
    const engine = await makeSystemEngine();
    addCamera(engine);
    const target = targetAt(engine, TARGET_AT);
    const camera = turnedCamera(engine);
    handleOf(engine, camera).lookAt(target);
    await settle(engine);
    expectRotation(engine, camera, FACING);
    engine.destroyEntity(target);
    const reused = targetAt(engine, { x: 0, y: 0, z: -10 });
    expect(unpackEntityId(reused).index).toBe(unpackEntityId(target).index);
    expect(unpackEntityId(reused).generation).not.toBe(unpackEntityId(target).generation);

    await settle(engine);

    expectRotation(engine, camera, FACING);
  });

  it("100 look-at cameras all turn toward one target in the same frame", async () => {
    const engine = await makeSystemEngine(256);
    addCamera(engine);
    const target = targetAt(engine, TARGET_AT);
    const cameras = Array.from({ length: 100 }, () => {
      const camera = turnedCamera(engine);
      handleOf(engine, camera).lookAt(target);
      return camera;
    });

    await settle(engine);

    const off = cameras.filter((id) => {
      const camera = engine.getComponent(id, Camera);
      const turn = [camera?.rotX ?? 0, camera?.rotY ?? 0, camera?.rotZ ?? 0];
      return turn.some((angle, axis) => Math.abs(angle - there(FACING[axis])) > 1e-6);
    });
    expect(off).toEqual([]);
  });

  it("two engines with the same entity reference follow their own targets", async () => {
    const engineA = await makeSystemEngine();
    const engineB = await makeSystemEngine();
    addCamera(engineA);
    addCamera(engineB);
    const ta = targetAt(engineA, TARGET_AT);
    const tb = targetAt(engineB, { x: -10, y: 10, z: 0 });
    expect(ta).toBe(tb);
    const a = turnedCamera(engineA);
    const b = turnedCamera(engineB);
    handleOf(engineA, a).lookAt(ta);
    handleOf(engineB, b).lookAt(tb);

    await settle(engineA);
    await settle(engineB);

    expectRotation(engineA, a, FACING);
    expectRotation(engineB, b, FACING_LEFT);
  });

  it("a look-at target without a 3D transform leaves the rotation unchanged, fires camera3d:look-at-lost and emits no event", async () => {
    const engine = await makeSystemEngine();
    const lost: EntityId[] = [];
    engine.hooks.hook("camera3d:look-at-lost", ({ targetId }) => void lost.push(targetId));
    const events = watchEvents(engine);
    addCamera(engine);
    const target = engine.createEntity();
    const camera = addCamera(engine);
    const handle = handleOf(engine, camera);
    handle.setRotation(0.1, 0.2, 0.3);
    const before = engine.getComponent(camera, Camera);
    handle.lookAt(target);

    await engine.advance(1 / 60);

    const after = engine.getComponent(camera, Camera);
    expect([after?.rotX, after?.rotY, after?.rotZ]).toEqual([
      before?.rotX,
      before?.rotY,
      before?.rotZ,
    ]);
    expect(lost).toEqual([target]);
    expect(failures(events)).toEqual([]);
  });

  it("unuse then use Camera3DPlugin keeps a look-at camera turning toward its target", async () => {
    const engine = await makePluginEngine();
    await engine.unuse("@gwenjs/camera3d");
    expect(await rejection(engine.use(Camera3DPlugin()))).toBeUndefined();
    addCamera(engine);
    const target = targetAt(engine, TARGET_AT);
    const camera = turnedCamera(engine);
    handleOf(engine, camera).lookAt(target);

    await settle(engine);

    expectRotation(engine, camera, FACING);
  });
});

describe("look-at an entity reference: two plugin engines", () => {
  it("two Camera3DPlugin engines with the same entity reference follow their own targets", async () => {
    const engineA = await makePluginEngine();
    const engineB = await makePluginEngine();
    addCamera(engineA);
    addCamera(engineB);
    const ta = targetAt(engineA, TARGET_AT);
    const tb = targetAt(engineB, { x: -10, y: 10, z: 0 });
    expect(ta).toBe(tb);
    const a = turnedCamera(engineA);
    const b = turnedCamera(engineB);
    handleOf(engineA, a).lookAt(ta);
    handleOf(engineB, b).lookAt(tb);

    await settle(engineA);
    await settle(engineB);

    expectRotation(engineA, a, FACING);
    expectRotation(engineB, b, FACING_LEFT);
  });
});
