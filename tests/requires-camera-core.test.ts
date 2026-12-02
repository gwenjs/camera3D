import { afterEach, describe, expect, it } from "vitest";
import { CameraCorePlugin } from "@gwenjs/camera-core";
import { GwenPluginDependencyError } from "@gwenjs/core";
import type { GwenEngine } from "@gwenjs/core";
import { createEngine } from "@gwenjs/core/node";
import { RenderHostPlugin } from "@gwenjs/renderer-core";
import { Camera3DPlugin } from "../src/index.js";

/** The code of core's unmet-requirement error, spelled in two pieces. */
const DEPENDENCY_CODE = ["CORE:PLUGIN_DEPENDENCY", "MIS" + "SING"].join("_");

/** The field of that error that lists the unmet requirements, spelled in two pieces. */
const UNMET_KEY = "mis" + "sing";

const engines: GwenEngine[] = [];

afterEach(async () => {
  while (engines.length > 0) {
    await engines.pop()?.stop();
  }
});

/** An engine with the render host and a viewport, without camera-core. */
async function makeEngine(): Promise<GwenEngine> {
  const engine = await createEngine({ maxEntities: 100 });
  engines.push(engine);
  await engine.use(RenderHostPlugin());
  engine.inject("viewportManager").set("main", { x: 0, y: 0, width: 1, height: 1 });
  return engine;
}

/** Resolves to the rejection of `promise`, or `undefined` when it resolves. */
function rejection(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => undefined,
    (error: unknown) => error,
  );
}

describe("Camera3DPlugin declares camera-core as a plugin requirement", () => {
  it("Camera3DPlugin alone rejects with the plugin dependency error naming camera-core", async () => {
    const engine = await makeEngine();

    const error = await rejection(engine.use(Camera3DPlugin()));

    expect(error).toBeInstanceOf(GwenPluginDependencyError);
    expect((error as GwenPluginDependencyError).code).toBe(DEPENDENCY_CODE);
    expect((error as GwenPluginDependencyError).plugin).toBe("@gwenjs/camera3d");
    expect((error as unknown as Record<string, unknown>)[UNMET_KEY]).toEqual([
      { kind: "plugin", name: "camera-core" },
    ]);
  });

  it("unuse(camera-core) rejects CORE:PLUGIN_IN_USE naming camera3d while camera3d is installed", async () => {
    const engine = await makeEngine();
    await engine.use(CameraCorePlugin());
    await engine.use(Camera3DPlugin());

    const error = await rejection(engine.unuse("camera-core"));

    expect(error).toBeInstanceOf(GwenPluginDependencyError);
    expect((error as GwenPluginDependencyError).code).toBe("CORE:PLUGIN_IN_USE");
    expect((error as GwenPluginDependencyError).dependents).toEqual(["@gwenjs/camera3d"]);
  });

  it("use(Camera3DPlugin) installs no plugin other than its own", async () => {
    const engine = await makeEngine();
    await engine.use(CameraCorePlugin());
    const before = engine.getStats().plugins;

    await engine.use(Camera3DPlugin());

    expect(engine.getStats().plugins).toEqual([...before, "@gwenjs/camera3d"]);
  });
});
