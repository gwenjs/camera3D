/**
 * Look-at tests that write an entity reference (an `{ index, generation }` object) into
 * `LookAtTarget.entityId`. They cannot run on the old u64 field (`git show HEAD:src/components.ts`
 * line 23): the write is a TypeError there, so they belong to the fix commit only.
 */
import { afterEach, describe, expect, it } from "vitest";
import { Camera, CameraCorePlugin, setCameraViewport } from "@gwenjs/camera-core";
import type { EntityId } from "@gwenjs/schema";
import type { GwenEngine } from "#gwen/core";
import { createEngine } from "@gwenjs/core/node";
import { RenderHostPlugin } from "@gwenjs/renderer-core";
import { Camera3DExtensionSystem, LookAtTarget, createCamera3DHandle } from "../src/index.js";

const engines: GwenEngine[] = [];

afterEach(async () => {
  while (engines.length > 0) {
    await engines.pop()?.stop();
  }
});

const MAX_ENTITIES = 100;

/** An engine with the render host, camera-core and `Camera3DExtensionSystem`, without the plugin. */
async function makeSystemEngine(): Promise<GwenEngine> {
  const engine = await createEngine({ maxEntities: MAX_ENTITIES });
  engines.push(engine);
  await engine.use(RenderHostPlugin());
  await engine.use(CameraCorePlugin());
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

function addCamera(engine: GwenEngine): EntityId {
  const id = engine.createEntity();
  engine.addComponent(id, Camera, {
    active: 1,
    priority: 0,
    projectionType: 1,
    x: 0,
    y: 0,
    z: 0,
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

function rotationOf(engine: GwenEngine, id: EntityId): [number?, number?, number?] {
  const camera = engine.getComponent(id, Camera);
  return [camera?.rotX, camera?.rotY, camera?.rotZ];
}

/** A look-at on `entityId` whose fixed point `(10, 0, 0)` is to the right of a camera at the origin. */
function addLookAt(
  engine: GwenEngine,
  camera: EntityId,
  entityId: { index: number; generation: number },
): void {
  engine.addComponent(camera, LookAtTarget, {
    entityId,
    fixedX: 10,
    fixedY: 0,
    fixedZ: 0,
    syncRotation: 0,
  });
}

describe("look-at a half-NULL entity reference", () => {
  // A half-NULL reference is an entity reference: no entity is there, so `locate` gives -1 and the
  // rotation stays. Read as the fixed point, the camera would turn to rotY -pi / 2.
  it("a reference with the NULL index lane only is not the fixed point", async () => {
    const engine = await makeSystemEngine();
    addCamera(engine);
    const camera = addCamera(engine);
    addLookAt(engine, camera, { index: 4294967295, generation: 0 });

    await engine.advance(1 / 60);

    expect(rotationOf(engine, camera)).toEqual([0, 0, 0]);
  });

  it("a reference with the NULL generation lane only is not the fixed point", async () => {
    const engine = await makeSystemEngine();
    addCamera(engine);
    const camera = addCamera(engine);
    addLookAt(engine, camera, { index: 0, generation: 4294967295 });

    await engine.advance(1 / 60);

    expect(rotationOf(engine, camera)).toEqual([0, 0, 0]);
  });
});

describe("look-at an entity reference past the entity capacity", () => {
  it("a reference with index maxEntities leaves the rotation unchanged and emits no event", async () => {
    const engine = await makeSystemEngine();
    const events = watchEvents(engine);
    addCamera(engine);
    const camera = addCamera(engine);
    createCamera3DHandle(camera, engine, engine.logger.child("camera3d:test")).setRotation(
      0.1,
      0.2,
      0.3,
    );
    const before = rotationOf(engine, camera);
    addLookAt(engine, camera, { index: MAX_ENTITIES, generation: 0 });

    await engine.advance(1 / 60);

    expect(rotationOf(engine, camera)).toEqual(before);
    expect(failures(events)).toEqual([]);
  });
});
