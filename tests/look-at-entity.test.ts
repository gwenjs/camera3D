import { afterEach, describe, expect, it } from "vitest";
import { Camera, CameraCorePlugin } from "@gwenjs/camera-core";
import { unpackEntityId } from "@gwenjs/core";
import type { EntityId, GwenEngine } from "@gwenjs/core";
import { createEngine } from "@gwenjs/core/node";
import { RenderHostPlugin } from "@gwenjs/renderer-core";
import { Camera3DExtensionSystem, Camera3DPlugin, createCamera3DHandle } from "../src/index.js";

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
  engine.inject("viewportManager").set("main", { x: 0, y: 0, width: 1, height: 1 });
  await engine.use(CameraCorePlugin());
  expect(await rejection(engine.use(Camera3DPlugin()))).toBeUndefined();
  return engine;
}

/** An engine that runs the look-at loop through `Camera3DExtensionSystem`. */
async function makeSystemEngine(maxEntities = 100): Promise<GwenEngine> {
  const engine = await makeEngine(maxEntities);
  expect(await rejection(engine.use(Camera3DExtensionSystem()))).toBeUndefined();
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
    events.push(event as WatchedEvent);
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
  return id;
}

function handleOf(engine: GwenEngine, id: EntityId) {
  return createCamera3DHandle(id, engine, engine.logger.child("camera3d:test"));
}

function rotYOf(engine: GwenEngine, id: EntityId): number | undefined {
  return engine.getComponent(id, Camera)?.rotY;
}

/** A target at (10, 0, 0) seen from a camera at the origin: `rotY` is pi / 2. */
const TARGET_AT = { x: 10, y: 0, z: 0 };

describe("look-at an entity reference: entity 0", () => {
  it("look-at the first entity ever created (index 0, generation 0) turns the camera toward it, through Camera3DExtensionSystem", async () => {
    const engine = await makeSystemEngine();
    const target = addCamera(engine, TARGET_AT);
    expect(target).toBe(0n);
    const camera = addCamera(engine);
    handleOf(engine, camera).lookAt(target);

    await engine.advance(1 / 60);

    expect(rotYOf(engine, camera)).toBeCloseTo(Math.PI / 2, 6);
  });

  it("look-at the first entity ever created (index 0, generation 0) turns the camera toward it, through Camera3DPlugin", async () => {
    const engine = await makePluginEngine();
    const target = addCamera(engine, TARGET_AT);
    expect(target).toBe(0n);
    const camera = addCamera(engine);
    handleOf(engine, camera).lookAt(target);

    await engine.advance(1 / 60);

    expect(rotYOf(engine, camera)).toBeCloseTo(Math.PI / 2, 6);
  });
});

describe("look-at an entity reference: targets that are not entity 0", () => {
  // Every guard below creates a filler camera first, so its target is not entity 0 (on the base,
  // `0n` means "no target": a guard on entity 0 would be red for the wrong reason).

  it("look-at an entity through Camera3DPlugin uses the Camera position of its target", async () => {
    const engine = await makePluginEngine();
    addCamera(engine);
    const target = addCamera(engine, TARGET_AT);
    expect(target).not.toBe(0n);
    const camera = addCamera(engine);
    handleOf(engine, camera).lookAt(target);

    await engine.advance(1 / 60);

    expect(rotYOf(engine, camera)).toBeCloseTo(Math.PI / 2, 6);
  });

  it("look-at a target created in a recycled slot (generation 1) turns the camera toward it", async () => {
    const engine = await makeSystemEngine();
    const filler = addCamera(engine);
    engine.destroyEntity(filler);
    const target = addCamera(engine, TARGET_AT);
    expect(unpackEntityId(target).generation).toBe(1);
    const camera = addCamera(engine);
    handleOf(engine, camera).lookAt(target);

    await engine.advance(1 / 60);

    expect(rotYOf(engine, camera)).toBeCloseTo(Math.PI / 2, 6);
  });

  it("a look-at target whose slot was recycled is not followed", async () => {
    const engine = await makeSystemEngine();
    addCamera(engine);
    const target = addCamera(engine, TARGET_AT);
    const camera = addCamera(engine);
    handleOf(engine, camera).lookAt(target);
    await engine.advance(1 / 60);
    expect(rotYOf(engine, camera)).toBeCloseTo(Math.PI / 2, 6);
    engine.destroyEntity(target);
    const reused = addCamera(engine, { x: 0, y: 0, z: -10 });
    expect(unpackEntityId(reused).index).toBe(unpackEntityId(target).index);
    expect(unpackEntityId(reused).generation).not.toBe(unpackEntityId(target).generation);

    await engine.advance(1 / 60);

    expect(rotYOf(engine, camera)).toBeCloseTo(Math.PI / 2, 6);
  });

  it("100 look-at cameras all turn toward one target in the same frame", async () => {
    const engine = await makeSystemEngine(256);
    addCamera(engine);
    const target = addCamera(engine, TARGET_AT);
    const cameras = Array.from({ length: 100 }, () => {
      const camera = addCamera(engine);
      handleOf(engine, camera).lookAt(target);
      return camera;
    });

    await engine.advance(1 / 60);

    const off = cameras.filter((id) => Math.abs((rotYOf(engine, id) ?? 0) - Math.PI / 2) > 1e-6);
    expect(off).toEqual([]);
  });

  it("two engines with the same entity reference follow their own targets", async () => {
    const engineA = await makeSystemEngine();
    const engineB = await makeSystemEngine();
    addCamera(engineA);
    addCamera(engineB);
    const ta = addCamera(engineA, TARGET_AT);
    const tb = addCamera(engineB, { x: 0, y: 0, z: -10 });
    expect(ta).toBe(tb);
    const a = addCamera(engineA);
    const b = addCamera(engineB);
    handleOf(engineA, a).lookAt(ta);
    handleOf(engineB, b).lookAt(tb);

    await engineA.advance(1 / 60);
    await engineB.advance(1 / 60);

    expect(rotYOf(engineA, a)).toBeCloseTo(Math.PI / 2, 6);
    expect(rotYOf(engineB, b)).toBeCloseTo(Math.PI, 6);
  });

  it("a look-at target without a Camera leaves the rotation unchanged and emits no event", async () => {
    const engine = await makeSystemEngine();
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
    expect(failures(events)).toEqual([]);
  });

  it("unuse then use Camera3DPlugin keeps a look-at camera turning toward its target", async () => {
    const engine = await makePluginEngine();
    await engine.unuse("@gwenjs/camera3d");
    expect(await rejection(engine.use(Camera3DPlugin()))).toBeUndefined();
    addCamera(engine);
    const target = addCamera(engine, TARGET_AT);
    const camera = addCamera(engine);
    handleOf(engine, camera).lookAt(target);

    await engine.advance(1 / 60);

    expect(rotYOf(engine, camera)).toBeCloseTo(Math.PI / 2, 6);
  });
});

describe("look-at an entity reference: two plugin engines", () => {
  it("two Camera3DPlugin engines with the same entity reference follow their own targets", async () => {
    const engineA = await makePluginEngine();
    const engineB = await makePluginEngine();
    addCamera(engineA);
    addCamera(engineB);
    const ta = addCamera(engineA, TARGET_AT);
    const tb = addCamera(engineB, { x: 0, y: 0, z: -10 });
    expect(ta).toBe(tb);
    const a = addCamera(engineA);
    const b = addCamera(engineB);
    handleOf(engineA, a).lookAt(ta);
    handleOf(engineB, b).lookAt(tb);

    await engineA.advance(1 / 60);
    await engineB.advance(1 / 60);

    expect(rotYOf(engineA, a)).toBeCloseTo(Math.PI / 2, 6);
    expect(rotYOf(engineB, b)).toBeCloseTo(Math.PI, 6);
  });
});
