import { CameraCorePlugin } from "@gwenjs/camera-core";
import type { GwenEngine } from "@gwenjs/core";
import { describePluginConformance } from "@gwenjs/plugin-conformance/vitest";
import { RenderHostPlugin } from "@gwenjs/renderer-core";

/** One camera per query of the extension system: orbit, look-at and path. */
async function fixture(engine: GwenEngine): Promise<void> {
  // Started first: components staged before the first frame make core warn about its staging view.
  await engine.startExternal();
  engine.inject("viewportManager").set("main", { x: 0, y: 0, width: 1, height: 1 });
  const service = engine.inject("camera3d");
  const orbit = service.getCamera3dHandle();
  const lookAt = service.getCamera3dHandle();
  const path = service.getCamera3dHandle();
  if (!orbit || !lookAt || !path) throw new Error("camera3d fixture: no handle");
  orbit.orbit({
    target: { x: 0, y: 0, z: 0 },
    radius: 5,
    speed: 1,
    elevation: 0,
    autoRotate: true,
  });
  lookAt.lookAt({ x: 0, y: 0, z: 10 });
  path.playPath([{ position: { x: 1, y: 1, z: 1 }, lookAt: { x: 0, y: 0, z: 0 }, duration: 1 }]);
}

describePluginConformance({
  packageName: "@gwenjs/camera3d",
  factories: [{ export: "Camera3DPlugin" }],
  frameworkProviders: [() => RenderHostPlugin(), () => CameraCorePlugin()],
  fixture,
});
