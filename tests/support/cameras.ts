import { CameraCorePlugin } from "@gwenjs/camera-core";
import { withCleanup } from "@gwenjs/core";
import type { GwenEngine } from "@gwenjs/core";
import { createEngine } from "@gwenjs/core/node";
import { RenderHostPlugin } from "@gwenjs/renderer-core";
import { Camera3DPlugin } from "../../src/plugin.js";
import { use3DCamera } from "../../src/use-3d-camera.js";
import type { Camera3DHandle, Use3DCameraOpts } from "../../src/types.js";

const engines: GwenEngine[] = [];

/** An engine with the render host, camera-core and the camera3D plugin. */
export async function bootEngine(): Promise<GwenEngine> {
  const engine = await createEngine({ maxEntities: 100 });
  engines.push(engine);
  await engine.use(RenderHostPlugin());
  await engine.use(CameraCorePlugin());
  await engine.use(Camera3DPlugin());
  return engine;
}

/** Stops every engine `bootEngine` booted. Call it from `afterEach`. */
export async function stopEngines(): Promise<void> {
  while (engines.length > 0) {
    await engines.pop()?.stop();
  }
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
