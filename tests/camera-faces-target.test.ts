/**
 * The rendered view of a look-at, orbit or path camera faces its target. The forward vector is read
 * from the view matrix that `writeCameraViews` fills, the same one a renderer loads.
 */
import { afterEach, describe, expect, it } from "vitest";
import {
  Camera,
  CameraCorePlugin,
  CameraPath,
  setCameraPath,
  setCameraViewport,
} from "@gwenjs/camera-core";
import type { CameraWaypoint } from "@gwenjs/camera-core";
import type { EntityId } from "@gwenjs/schema";
import type { GwenEngine } from "#gwen/core";
import { createEngine } from "@gwenjs/core/node";
import {
  RenderHostPlugin,
  ScreenPlugin,
  StaticSizeProvider,
  writeCameraViews,
} from "@gwenjs/renderer-core";
import type { RenderView } from "@gwenjs/renderer-core";
import { LookAtTarget, NO_TARGET, OrbitBehavior } from "../src/components.js";
import { Camera3DPlugin } from "../src/plugin.js";
import { there } from "./support/there.js";

const engines: GwenEngine[] = [];

afterEach(async () => {
  while (engines.length > 0) {
    await engines.pop()?.stop();
  }
});

/** An engine with the render host, a static 800x600 screen, camera-core and the camera3D plugin. */
async function makeEngine(): Promise<GwenEngine> {
  const engine = await createEngine({ maxEntities: 100 });
  engines.push(engine);
  await engine.use(RenderHostPlugin());
  await engine.use(ScreenPlugin({ sizeProvider: StaticSizeProvider({ width: 800, height: 600 }) }));
  await engine.use(CameraCorePlugin());
  await engine.use(Camera3DPlugin());
  return engine;
}

type Vec3 = [number, number, number];

function addCamera(engine: GwenEngine, position: Vec3, rotation: Vec3 = [0, 0, 0]): EntityId {
  const id = engine.createEntity();
  engine.addComponent(id, Camera, {
    active: 1,
    priority: 0,
    projectionType: 1,
    x: position[0],
    y: position[1],
    z: position[2],
    rotX: rotation[0],
    rotY: rotation[1],
    rotZ: rotation[2],
    zoom: 1,
    fov: Math.PI / 3,
    near: 0.1,
    far: 1000,
  });
  setCameraViewport(engine, id, "main");
  return id;
}

function addFixedLookAt(engine: GwenEngine, camera: EntityId, point: Vec3): void {
  engine.addComponent(camera, LookAtTarget, {
    entityId: NO_TARGET,
    fixedX: point[0],
    fixedY: point[1],
    fixedZ: point[2],
    syncRotation: 0,
  });
}

function positionOf(engine: GwenEngine, id: EntityId): Vec3 {
  const camera = there(engine.getComponent(id, Camera), "the camera");
  return [camera.x, camera.y, camera.z];
}

/** `writeCameraViews` into one slot, then the world forward: minus the third row of the view matrix. */
function renderedForward(engine: GwenEngine): Vec3 {
  const view: RenderView = {
    viewportId: "",
    eye: "none",
    viewMatrix: new Float32Array(16),
    projectionMatrix: new Float32Array(16),
    pixelRect: { x: 0, y: 0, width: 0, height: 0 },
  };
  expect(writeCameraViews(engine, [view])).toBe(1);
  const m = view.viewMatrix;
  return [-there(m[2]), -there(m[6]), -there(m[10])];
}

/** Cosine of the angle between the rendered forward and the direction from `from` to `to`. */
function facing(forward: Vec3, from: Vec3, to: Vec3): number {
  const d: Vec3 = [to[0] - from[0], to[1] - from[1], to[2] - from[2]];
  const length = Math.hypot(d[0], d[1], d[2]);
  return (forward[0] * d[0] + forward[1] * d[1] + forward[2] * d[2]) / length;
}

describe("a camera faces its target in the rendered view", () => {
  it("orbit camera at elevation pi/6 faces its target in the rendered view", async () => {
    const engine = await makeEngine();
    const target: Vec3 = [3, -1, 2];
    const camera = addCamera(engine, [0, 0, 0]);
    engine.addComponent(camera, OrbitBehavior, {
      targetX: target[0],
      targetY: target[1],
      targetZ: target[2],
      radius: 10,
      speed: 0,
      elevation: Math.PI / 6,
      autoRotate: 0,
      angle: Math.PI / 3,
    });

    await engine.advance(1 / 60);

    expect(facing(renderedForward(engine), positionOf(engine, camera), target)).toBeGreaterThan(
      0.99,
    );
  });

  it("look-at camera faces a fixed point below it in the rendered view", async () => {
    const engine = await makeEngine();
    const target: Vec3 = [6, -5, -2];
    const camera = addCamera(engine, [2, 1, 10]);
    addFixedLookAt(engine, camera, target);

    await engine.advance(1 / 60);

    expect(facing(renderedForward(engine), positionOf(engine, camera), target)).toBeGreaterThan(
      0.99,
    );
  });

  it("path waypoint lookAt faces its point in the rendered view", async () => {
    const engine = await makeEngine();
    const target: Vec3 = [6, -5, -2];
    const camera = addCamera(engine, [2, 1, 10]);
    const waypoints: CameraWaypoint[] = [
      {
        position: { x: 2, y: 1, z: 10 },
        duration: 2,
        lookAt: { x: target[0], y: target[1], z: target[2] },
      },
    ];
    setCameraPath(engine, camera, { waypoints, opts: {}, elapsed: 0 });
    engine.addComponent(camera, CameraPath, { index: 0, progress: 0 });

    await engine.advance(1 / 60);

    expect(facing(renderedForward(engine), positionOf(engine, camera), target)).toBeGreaterThan(
      0.99,
    );
  });
});

describe("a camera on its own look-at target", () => {
  it("look-at camera on its own target zeroes rotX and rotY and leaves rotZ", async () => {
    const engine = await makeEngine();
    const camera = addCamera(engine, [3, 4, 5], [0.1, 0.2, 0.3]);
    addFixedLookAt(engine, camera, [3, 4, 5]);

    await engine.advance(1 / 60);

    // The look-at writes rotX and rotY (zero on its own target) and leaves rotZ alone.
    const { rotX, rotY, rotZ } = there(engine.getComponent(camera, Camera), "the camera");
    expect(rotX).toBeCloseTo(0, 6);
    expect(rotY).toBeCloseTo(0, 6);
    expect(rotZ).toBeCloseTo(0.3, 6);
  });
});
