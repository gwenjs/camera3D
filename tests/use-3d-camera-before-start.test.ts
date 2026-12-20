import { afterEach, describe, expect, it } from "vitest";
import { Camera, CameraCorePlugin, getCameraViewport } from "@gwenjs/camera-core";
import type { EntityId } from "@gwenjs/schema";
import type { GwenEngine } from "#gwen/core";
import { createEngine } from "@gwenjs/core/node";
import { defineSystem } from "#gwen/system";
import { RenderHostPlugin } from "@gwenjs/renderer-core";
import { Camera3DPlugin, use3DCamera } from "../src/index.js";
import type { Camera3DHandle } from "../src/index.js";

const engines: GwenEngine[] = [];

afterEach(async () => {
  while (engines.length > 0) await engines.pop()?.stop();
});

/** The camera entity bound to `viewport` (test-only read through the deprecated live query). */
function cameraOn(engine: GwenEngine, viewport: string): EntityId | undefined {
  return [...engine.createLiveQuery([Camera])]
    .map((entity) => entity.id)
    .find((id) => getCameraViewport(engine, id) === viewport);
}

describe("use3DCamera before engine start", () => {
  it("use3DCamera in a system factory before start returns a handle with only RenderHostPlugin", async () => {
    const engine = await createEngine({ maxEntities: 100 });
    engines.push(engine);
    await engine.use(RenderHostPlugin());
    await engine.use(CameraCorePlugin());
    await engine.use(Camera3DPlugin());

    const created: { handle?: Camera3DHandle } = {};
    const Spawn = defineSystem("SpawnCameraBeforeStart", () => {
      created.handle = use3DCamera();
    });
    await engine.use(Spawn());

    expect(engine.state).toBe("idle");
    expect(typeof created.handle?.setPosition).toBe("function");
    expect(cameraOn(engine, "main")).toBeDefined();
  });
});
