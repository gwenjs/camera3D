import { CameraCorePlugin } from "@gwenjs/camera-core";
import { withCleanup } from "#gwen/core";
import type { EntityId } from "@gwenjs/schema";
import type { GwenEngine } from "#gwen/core";
import { defineActor, definePrefab, useTransform3D } from "#gwen/actor";
import { createEngine } from "@gwenjs/core/node";
import { RenderHostPlugin } from "@gwenjs/renderer-core";
import { Camera3DPlugin } from "../../src/plugin.js";
import { use3DCamera } from "../../src/use-3d-camera.js";
import type { Camera3DHandle, Use3DCameraOpts } from "../../src/types.js";

const engines: GwenEngine[] = [];

/** A unit quaternion. */
export interface Turn {
  x: number;
  y: number;
  z: number;
  w: number;
}

/** An actor that holds a 3D transform at `at`, turned by `turn`, and nothing else. */
const Target = defineActor(
  "camera3d-test-target",
  definePrefab([]),
  (at: { x: number; y: number; z: number; turn: Turn }) => {
    const transform = useTransform3D();
    transform.setPosition(at.x, at.y, at.z);
    transform.setRotation(at.turn.x, at.turn.y, at.turn.z, at.turn.w);
  },
);

/** Installs the `Target` actor, so `targetAt` can spawn an entity that holds a 3D transform. */
export async function installTargets(engine: GwenEngine): Promise<void> {
  await engine.use(Target._plugin);
}

/**
 * An engine with the render host, camera-core, the camera3D plugin and the `Target` actor. With
 * `physicsHz`, it is started and runs fixed steps: a short `advance` is a picture with no step.
 */
export async function bootEngine(options: { physicsHz?: number } = {}): Promise<GwenEngine> {
  const engine = await createEngine({ maxEntities: 100, ...options });
  engines.push(engine);
  await engine.use(RenderHostPlugin());
  await engine.use(CameraCorePlugin());
  await engine.use(Camera3DPlugin());
  await installTargets(engine);
  if (options.physicsHz !== undefined) await engine.startExternal();
  return engine;
}

/** Stops every engine `bootEngine` booted. Call it from `afterEach`. */
export async function stopEngines(): Promise<void> {
  while (engines.length > 0) {
    await engines.pop()?.stop();
  }
}

/** An entity that holds a 3D transform at `at` and no `Camera`. `turn` is a yaw in radians or a quaternion. */
export function targetAt(
  engine: GwenEngine,
  at: { x: number; y: number; z: number },
  turn: number | Turn = 0,
): EntityId {
  const quaternion =
    typeof turn === "number" ? { x: 0, y: Math.sin(turn / 2), z: 0, w: Math.cos(turn / 2) } : turn;
  return engine.run(() => Target._plugin.spawn({ ...at, turn: quaternion }));
}

/** A `use3DCamera` camera on viewport `main`, made inside an engine context. */
export function cameraOn(engine: GwenEngine, opts?: Use3DCameraOpts): Camera3DHandle {
  const [handle] = engine.run(() => withCleanup(() => use3DCamera(opts)));
  return handle;
}

/** The pushed view of viewport `main`: position and Euler rotation (YXZ, radians). */
export function viewOf(engine: GwenEngine) {
  const transform = engine.inject("cameraManager").get("main")?.worldTransform;
  return {
    position: transform?.position ?? { x: Number.NaN, y: Number.NaN, z: Number.NaN },
    rotation: transform?.rotation ?? { x: Number.NaN, y: Number.NaN, z: Number.NaN },
  };
}

/** Advances `frames` steps of 1/60 s. */
export async function advanceFrames(engine: GwenEngine, frames: number): Promise<void> {
  for (let frame = 0; frame < frames; frame += 1) {
    await engine.advance(1 / 60);
  }
}
