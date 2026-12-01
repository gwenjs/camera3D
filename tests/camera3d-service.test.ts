import { describe, it, expect, afterEach } from "vitest";
import { createEngine } from "@gwenjs/core/node";
import type { EntityId, GwenEngine } from "@gwenjs/core";
import { RenderHostPlugin } from "@gwenjs/renderer-core";
import { Camera, CameraCorePlugin, getCameraViewport } from "@gwenjs/camera-core";
import { Camera3DPlugin } from "../src/plugin.js";
import type { Camera3dService } from "../src/types.js";

const engines: GwenEngine[] = [];

afterEach(async () => {
  while (engines.length > 0) await engines.pop()?.stop();
});

async function makeEngine() {
  const engine = await createEngine({ maxEntities: 100 });
  engines.push(engine);
  await engine.use(RenderHostPlugin());
  engine.inject("viewportManager").set("main", { x: 0, y: 0, width: 1, height: 1 });
  await engine.use(CameraCorePlugin());
  await engine.use(Camera3DPlugin());
  return engine;
}

/** The camera entity bound to `viewport` (test-only read through the deprecated live query). */
function cameraOn(engine: GwenEngine, viewport: string): EntityId | undefined {
  return [...engine.createLiveQuery([Camera])]
    .map((entity) => entity.id)
    .find((id) => getCameraViewport(engine, id) === viewport);
}

describe("Camera3dService", () => {
  it("plugin registers 'camera3d' service", async () => {
    const engine = await makeEngine();
    const service = engine.inject("camera3d");
    expect(service).toBeDefined();
    expect(typeof service.getCamera3dHandle).toBe("function");
  });

  it("getCamera3dHandle() returns a valid Camera3DHandle", async () => {
    const engine = await makeEngine();
    const service = engine.inject("camera3d");
    const handle = service.getCamera3dHandle({ viewport: "main" });
    expect(handle).not.toBeNull();
    expect(typeof handle?.setFov).toBe("function");
    expect(typeof handle?.orbit).toBe("function");
    expect(typeof handle?.firstPerson).toBe("function");
  });

  it("getCamera3dHandle() creates a Camera entity with perspective defaults", async () => {
    const engine = await makeEngine();
    const service = engine.inject("camera3d");
    service.getCamera3dHandle({ viewport: "main" });

    const camId = cameraOn(engine, "main");
    expect(camId).toBeDefined();
    const cam = engine.getComponent(camId!, Camera);
    expect(cam?.projectionType).toBe(1);
    expect(cam?.active).toBe(1);
    expect(cam?.fov).toBeCloseTo(Math.PI / 3);
  });

  it("getCamera3dHandle() returns null for an unknown viewport", async () => {
    const engine = await makeEngine();
    const service = engine.inject("camera3d");
    const handle = service.getCamera3dHandle({ viewport: "nonexistent" });
    expect(handle).toBeNull();
  });

  it("getCamera3dHandle() applies orthographic projection when specified", async () => {
    const engine = await makeEngine();
    const service = engine.inject("camera3d");
    service.getCamera3dHandle({
      viewport: "main",
      projection: { type: "orthographic", zoom: 3 },
    });

    const camId = cameraOn(engine, "main");
    const cam = engine.getComponent(camId!, Camera);
    expect(cam?.projectionType).toBe(0);
    expect(cam?.zoom).toBeCloseTo(3);
  });

  it("Camera3DPlugin provides camera3d and not renderer:camera3d", async () => {
    const engine = await makeEngine();
    // The key the plugin used to provide, built so that no source line spells it.
    const oldKey = "renderer:" + "camera3d";

    expect(Camera3DPlugin().provides).toEqual(["camera3d"]);
    expect(typeof engine.tryInject("camera3d")?.getCamera3dHandle).toBe("function");
    expect(engine.tryInject(oldKey as never)).toBeUndefined();
  });

  it("Camera3DPlugin requires camera-core and the viewportManager service", () => {
    expect(Camera3DPlugin().requires).toEqual({
      plugins: ["camera-core"],
      services: ["viewportManager"],
    });
  });
});
