import { afterEach, describe, expect, it } from "vitest";
import {
  Camera,
  CameraCorePlugin,
  CameraPath,
  CameraShake,
  getCameraPath,
  getCameraViewport,
  setCameraPath,
  setCameraViewport,
} from "@gwenjs/camera-core";
import type { CameraWaypoint } from "@gwenjs/camera-core";
import { GwenPluginDependencyError } from "#gwen/core";
import { unpackEntityId } from "@gwenjs/schema";
import type { EntityId } from "@gwenjs/schema";
import type { GwenEngine } from "#gwen/core";
import { createEngine } from "@gwenjs/core/node";
import { defineSystem, onBeforeUpdate, useQuery } from "#gwen/system";
import { RenderHostPlugin } from "@gwenjs/renderer-core";
import {
  Camera3DExtensionSystem,
  Camera3DPlugin,
  LookAtTarget,
  OrbitBehavior,
  createCamera3DHandle,
  use3DCamera,
} from "../src/index.js";
import { NO_TARGET } from "../src/components.js";
import { quatFromEuler } from "@gwenjs/math";
import { installTargets, targetAt } from "./support/cameras.js";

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

/** An engine with the render host and camera-core: a camera is turned when camera-core pushes it. */
async function makeCameraEngine(): Promise<GwenEngine> {
  const engine = await makeEngine();
  await engine.use(RenderHostPlugin());
  await engine.use(CameraCorePlugin());
  return engine;
}

/** An engine with the render host, camera-core and the camera3D plugin. */
async function makePluginEngine(): Promise<GwenEngine> {
  const engine = await makeCameraEngine();
  expect(await rejection(engine.use(Camera3DPlugin()))).toBeUndefined();
  return engine;
}

/** Advances `frames` steps of 1/60 s. */
async function advance(engine: GwenEngine, frames: number): Promise<void> {
  for (let frame = 0; frame < frames; frame += 1) {
    await engine.advance(1 / 60);
  }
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
  context?: Record<string, unknown>;
}

/** Every event of `engine.errors`, in order. */
function watchEvents(engine: GwenEngine): WatchedEvent[] {
  const events: WatchedEvent[] = [];
  engine.errors.on((event) => {
    events.push(event as WatchedEvent);
  });
  return events;
}

/** The `error` and `fatal` events. A first frame with staged components also emits a core warning. */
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

function addOrbit(engine: GwenEngine, speed: number, withShake = false): EntityId {
  const id = addCamera(engine);
  engine.addComponent(id, OrbitBehavior, {
    targetX: 0,
    targetY: 0,
    targetZ: 0,
    radius: 10,
    speed,
    elevation: 0,
    autoRotate: 1,
    angle: 0,
  });
  if (withShake) {
    engine.addComponent(id, CameraShake, { trauma: 0, decay: 0.8, maxX: 1, maxY: 1 });
  }
  return id;
}

/** Every camera entity of `engine` (test-only read through the deprecated live query). */
function cameraIds(engine: GwenEngine): EntityId[] {
  return [...engine.createLiveQuery([Camera])].map((entity) => entity.id);
}

function angleOf(engine: GwenEngine, id: EntityId): number | undefined {
  return engine.getComponent(id, OrbitBehavior)?.angle;
}

/** A look-at toward `target`, or toward the fixed point `fixed` when `target` is omitted. */
function addLookAt(
  engine: GwenEngine,
  camera: EntityId,
  target?: EntityId,
  fixed = { x: 0, y: 0, z: 0 },
): void {
  setCameraViewport(engine, camera, "main"); // camera-core turns the cameras that it pushes
  engine.addComponent(camera, LookAtTarget, {
    entityId: target === undefined ? NO_TARGET : unpackEntityId(target),
    fixedX: fixed.x,
    fixedY: fixed.y,
    fixedZ: fixed.z,
    syncRotation: 0,
  });
}

/** Turns `camera` to (0.1, 0.2, 0.3), so a look-at that resets the rotation is seen. */
function turn(engine: GwenEngine, camera: EntityId): void {
  engine.addComponent(camera, Camera, {
    ...engine.getComponent(camera, Camera)!,
    rotX: 0.1,
    rotY: 0.2,
    rotZ: 0.3,
  });
}

/** Pitch, yaw and roll of `camera`, each to 5 decimals. */
function expectRotation(engine: GwenEngine, camera: EntityId, [x, y, z]: number[]): void {
  const { rotX, rotY, rotZ } = engine.getComponent(camera, Camera)!;
  expect(rotX).toBeCloseTo(x!, 5);
  expect(rotY).toBeCloseTo(y!, 5);
  expect(rotZ).toBeCloseTo(z!, 5);
}

/** Up and to the right of a camera at the origin: pitch pi / 4, yaw -pi / 2, the roll is kept. */
const FACING_UP_RIGHT = [Math.PI / 4, -Math.PI / 2, 0.3];

const FOV_PATH: CameraWaypoint[] = [{ position: { x: 0, y: 0, z: 0 }, duration: 2, fov: 1.2 }];

function addPath(engine: GwenEngine, camera: EntityId, waypoints: CameraWaypoint[]): void {
  setCameraPath(engine, camera, { waypoints, opts: {}, elapsed: 0 });
  engine.addComponent(camera, CameraPath, { index: 0, progress: 0 });
}

describe("Camera3DExtensionSystem on the hook-only core: orbit", () => {
  it("one orbit camera advances its angle by speed/60 after advance(1/60)", async () => {
    const engine = await makeEngine();
    const events = watchEvents(engine);
    expect(await rejection(engine.use(Camera3DExtensionSystem()))).toBeUndefined();
    const camera = addOrbit(engine, Math.PI);

    await engine.advance(1 / 60);

    expect(angleOf(engine, camera)).toBeCloseTo(Math.PI / 60, 6);
    expect(failures(events)).toEqual([]);
  });

  it("a frame with zero cameras emits no event, and the next frame moves a camera added after it", async () => {
    const engine = await makeEngine();
    const events = watchEvents(engine);
    expect(await rejection(engine.use(Camera3DExtensionSystem()))).toBeUndefined();

    await engine.advance(1 / 60);
    expect(events).toEqual([]);

    const camera = addOrbit(engine, Math.PI);
    await engine.advance(1 / 60);

    expect(angleOf(engine, camera)).toBeCloseTo(Math.PI / 60, 6);
  });

  it("orbit cameras in two archetypes both move in the same frame", async () => {
    const engine = await makeEngine();
    expect(await rejection(engine.use(Camera3DExtensionSystem()))).toBeUndefined();
    const plain = addOrbit(engine, Math.PI);
    const shaken = addOrbit(engine, Math.PI, true);

    await engine.advance(1 / 60);

    expect(angleOf(engine, plain)).toBeCloseTo(Math.PI / 60, 6);
    expect(angleOf(engine, shaken)).toBeCloseTo(Math.PI / 60, 6);
  });

  it("100 orbit cameras all move in one frame", async () => {
    const engine = await makeEngine(100);
    expect(await rejection(engine.use(Camera3DExtensionSystem()))).toBeUndefined();
    const cameras = Array.from({ length: 100 }, () => addOrbit(engine, Math.PI));

    await engine.advance(1 / 60);

    expect(cameras.filter((id) => angleOf(engine, id) === 0)).toEqual([]);
    expect(cameras.length).toBe(100);
  });

  it("an orbit camera reaches the camera manager in the same frame", async () => {
    const engine = await makePluginEngine();
    const camera = addOrbit(engine, Math.PI);
    setCameraViewport(engine, camera, "main");

    await engine.advance(1 / 60);

    const position = engine.inject("cameraManager").get("main")?.worldTransform.position;
    expect(position?.x).toBeCloseTo(10 * Math.sin(Math.PI / 60), 4);
  });
});

describe("Camera3DExtensionSystem on the hook-only core: look-at and path", () => {
  it("look-at a fixed point to the left of and above the camera turns it to rotY pi / 2 and rotX pi / 4", async () => {
    const engine = await makeCameraEngine();
    expect(await rejection(engine.use(Camera3DExtensionSystem()))).toBeUndefined();
    const camera = addCamera(engine);
    addLookAt(engine, camera, undefined, { x: -10, y: 10, z: 0 });

    await engine.advance(1 / 60);

    const { rotX, rotY } = engine.getComponent(camera, Camera)!;
    expect(rotY).toBeCloseTo(Math.PI / 2, 6);
    expect(rotX).toBeCloseTo(Math.PI / 4, 6);
  });

  it("look-at an entity uses the 3D transform of its target", async () => {
    const engine = await makeCameraEngine();
    expect(await rejection(engine.use(Camera3DExtensionSystem()))).toBeUndefined();
    await installTargets(engine);
    const camera = addCamera(engine);
    turn(engine, camera);
    const target = targetAt(engine, { x: 10, y: 10, z: 0 });
    addLookAt(engine, camera, target);

    await advance(engine, 3);

    expectRotation(engine, camera, FACING_UP_RIGHT);
  });

  it("a destroyed look-at target leaves the rotation unchanged and emits no event", async () => {
    const engine = await makeCameraEngine();
    const events = watchEvents(engine);
    expect(await rejection(engine.use(Camera3DExtensionSystem()))).toBeUndefined();
    await installTargets(engine);
    const camera = addCamera(engine);
    turn(engine, camera);
    const target = targetAt(engine, { x: 10, y: 10, z: 0 });
    addLookAt(engine, camera, target);
    await advance(engine, 3);
    engine.destroyEntity(target);

    await engine.advance(1 / 60);

    expectRotation(engine, camera, FACING_UP_RIGHT);
    expect(failures(events)).toEqual([]);
  });

  it("first-person look-at copies the rotation of the 3D transform of its target", async () => {
    const engine = await makeCameraEngine();
    expect(await rejection(engine.use(Camera3DExtensionSystem()))).toBeUndefined();
    await installTargets(engine);
    const camera = addCamera(engine);
    turn(engine, camera);
    const target = targetAt(engine, { x: 0, y: 0, z: 0 }, quatFromEuler(0.25, 0.5, 0.75));
    setCameraViewport(engine, camera, "main");
    engine.addComponent(camera, LookAtTarget, {
      entityId: unpackEntityId(target),
      fixedX: 0,
      fixedY: 0,
      fixedZ: 0,
      syncRotation: 1,
    });

    await advance(engine, 3);

    expectRotation(engine, camera, [0.25, 0.5, 0.75]);
  });

  it("a path waypoint with fov 1.2 sets Camera.fov to 1.2", async () => {
    const engine = await makeCameraEngine();
    expect(await rejection(engine.use(Camera3DExtensionSystem()))).toBeUndefined();
    const camera = addCamera(engine);
    addPath(engine, camera, FOV_PATH);

    await engine.advance(1 / 60);

    expect(engine.getComponent(camera, Camera)?.fov).toBeCloseTo(1.2, 6);
  });
});

describe("Camera3DExtensionSystem on the hook-only core: per-entity guard", () => {
  it("orbit, look-at and path cameras run 3 frames with 0 CORE:QUERY_PER_ENTITY_PATH events and the orbit angle moved", async () => {
    const engine = await makeCameraEngine();
    const events = watchEvents(engine);
    expect(await rejection(engine.use(Camera3DExtensionSystem()))).toBeUndefined();
    const orbit = addOrbit(engine, Math.PI);
    await installTargets(engine);
    const lookAt = addCamera(engine);
    addLookAt(engine, lookAt, undefined, { x: 0, y: 0, z: -10 });
    const target = targetAt(engine, { x: 10, y: 0, z: 0 });
    const follower = addCamera(engine);
    addLookAt(engine, follower, target);
    const path = addCamera(engine);
    addPath(engine, path, FOV_PATH);

    await engine.advance(1 / 60);
    await engine.advance(1 / 60);
    await engine.advance(1 / 60);

    expect(angleOf(engine, orbit)).toBeCloseTo((3 * Math.PI) / 60, 6);
    expect(engine.getComponent(follower, Camera)?.rotY).toBeCloseTo(-Math.PI / 2, 6);
    expect(events.filter((event) => event.code === "CORE:QUERY_PER_ENTITY_PATH")).toEqual([]);
  });

  it("mutant fixture: a system calling each() in onBeforeUpdate emits exactly one CORE:QUERY_PER_ENTITY_PATH", async () => {
    const engine = await makeEngine();
    const events = watchEvents(engine);
    const EachSystem = defineSystem("EachSystem", () => {
      const query = useQuery([Camera]);
      onBeforeUpdate(() => {
        for (const _camera of query.each()) {
          // the per-entity path under test
        }
      });
    });
    await engine.use(EachSystem());
    addCamera(engine);

    await engine.advance(1 / 60);
    await engine.advance(1 / 60);

    const perEntity = events.filter((event) => event.code === "CORE:QUERY_PER_ENTITY_PATH");
    expect(perEntity.length).toBe(1);
    expect(perEntity[0]?.context).toMatchObject({
      api: "Query.each",
      phase: "engine:before-update",
    });
  });
});

describe("Camera3DPlugin on the hook-only core", () => {
  it("two engines advance their own orbit cameras by their own speeds", async () => {
    const engineA = await makeEngine();
    const engineB = await makeEngine();
    expect(await rejection(engineA.use(Camera3DExtensionSystem()))).toBeUndefined();
    expect(await rejection(engineB.use(Camera3DExtensionSystem()))).toBeUndefined();
    const a = addOrbit(engineA, Math.PI);
    const b = addOrbit(engineB, 2 * Math.PI);
    expect(a).toBe(b);

    await engineA.advance(1 / 60);
    await engineB.advance(1 / 60);

    expect(angleOf(engineA, a)).toBeCloseTo(Math.PI / 60, 6);
    expect(angleOf(engineB, b)).toBeCloseTo((2 * Math.PI) / 60, 6);
  });

  it("unuse then use Camera3DPlugin moves the angle once per frame", async () => {
    const engine = await makePluginEngine();
    await engine.unuse("@gwenjs/camera3d");
    expect(await rejection(engine.use(Camera3DPlugin()))).toBeUndefined();
    const camera = addOrbit(engine, Math.PI);

    await engine.advance(1 / 60);

    expect(angleOf(engine, camera)).toBeCloseTo(Math.PI / 60, 6);
  });

  it("Camera3DPlugin alone rejects with a GwenPluginDependencyError naming camera-core", async () => {
    const engine = await makeEngine();
    await engine.use(RenderHostPlugin());

    const error = await rejection(engine.use(Camera3DPlugin()));

    expect(error).toBeInstanceOf(GwenPluginDependencyError);
    expect((error as Error).message).toContain("camera-core");
  });
});

describe("camera3D on the camera-core per-engine verbs", () => {
  async function makeHandleEngine(): Promise<{ engine: GwenEngine; id: EntityId }> {
    const engine = await makePluginEngine();
    await installTargets(engine);
    const id = addCamera(engine);
    return { engine, id };
  }

  it("a camera path set through the camera3D handle is read back through getCameraPath on the same engine and not on a second engine", async () => {
    const a = await makeHandleEngine();
    const b = await makeHandleEngine();
    expect(a.id).toBe(b.id);
    const handle = createCamera3DHandle(a.id, a.engine, a.engine.logger.child("camera3d:test"));

    handle.playPath(FOV_PATH);

    expect(getCameraPath(a.engine, a.id)?.waypoints).toEqual(FOV_PATH);
    expect(getCameraPath(b.engine, b.id)).toBeUndefined();
  });

  it("follow, setPosition and orbit drop the path stored for the camera", async () => {
    const { engine, id } = await makeHandleEngine();
    const handle = createCamera3DHandle(id, engine, engine.logger.child("camera3d:test"));
    const dropped: Array<unknown> = [];

    for (const act of [
      () => handle.follow(targetAt(engine, { x: 0, y: 0, z: 0 })),
      () => handle.setPosition(1, 2, 3),
      () => handle.orbit({ target: { x: 0, y: 0, z: 0 }, radius: 1, speed: 1, elevation: 0 }),
    ]) {
      handle.playPath(FOV_PATH);
      act();
      dropped.push(getCameraPath(engine, id));
    }

    expect(dropped).toEqual([undefined, undefined, undefined]);
  });

  it("setViewport through the handle is read back through getCameraViewport on the same engine only", async () => {
    const a = await makeHandleEngine();
    const b = await makeHandleEngine();
    a.engine.inject("viewportManager").set("minimap", { x: 0, y: 0, width: 0.2, height: 0.2 });
    const handle = createCamera3DHandle(a.id, a.engine, a.engine.logger.child("camera3d:test"));

    handle.setViewport("minimap");

    expect(getCameraViewport(a.engine, a.id)).toBe("minimap");
    expect(getCameraViewport(b.engine, b.id)).toBeUndefined();
  });

  it("use3DCamera binds the camera to its viewport on the engine that created it", async () => {
    const a = await makeHandleEngine();
    const b = await makeHandleEngine();
    a.engine.inject("viewportManager").set("hud", { x: 0, y: 0, width: 1, height: 1 });
    const created: EntityId[] = [];
    const Spawn = defineSystem("Spawn", () => {
      use3DCamera({ viewport: "hud" });
    });
    // use3DCamera needs a system or actor scope
    await a.engine.use(Spawn());
    created.push(...cameraIds(a.engine));

    expect(created.map((id) => getCameraViewport(a.engine, id))).toContain("hud");
    expect(created.map((id) => getCameraViewport(b.engine, id))).not.toContain("hud");
  });

  it("getCamera3dHandle binds the camera to its viewport on the engine that created it", async () => {
    const a = await makeHandleEngine();
    const b = await makeHandleEngine();
    a.engine.inject("camera3d").getCamera3dHandle({ viewport: "main" });

    expect(cameraIds(a.engine).map((id) => getCameraViewport(a.engine, id))).toContain("main");
    expect(cameraIds(b.engine).map((id) => getCameraViewport(b.engine, id))).not.toContain("main");
  });
});
