import { onCleanup } from "#gwen/core";
import { getCurrentScope } from "@gwenjs/kit";
import { GwenPluginNotFoundError } from "@gwenjs/schema";
import type { GwenEngineState, GwenPluginEngine } from "@gwenjs/schema";

/** The part of the engine the check reads: how far it is, and what is installed. */
export interface CheckedEngine extends Pick<GwenPluginEngine, "hooks"> {
  readonly state: GwenEngineState;
  getStats(): { readonly plugins: readonly string[] };
}

/**
 * The system of camera-core, which draws the cameras. It is listed as soon as the setup of camera-core
 * begins, before the plugin itself.
 */
const DRAWS_CAMERAS = "CameraSystem";

/** In a scene, or once the engine runs, the plugins are there. Before that, camera-core can still come. */
export function installsAreOver(engine: CheckedEngine): boolean {
  return engine.state !== "idle" || typeof getCurrentScope()?.scene === "string";
}

/**
 * Throws when nothing draws the cameras. `caller` is the installed system that made the camera: one the
 * game named `CameraSystem` draws nothing, and camera-core could not install its own.
 */
function check(engine: CheckedEngine, caller?: string): void {
  const { plugins } = engine.getStats();
  if (caller !== DRAWS_CAMERAS && plugins.includes(DRAWS_CAMERAS)) return;
  throw new GwenPluginNotFoundError({
    pluginName: "camera-core",
    composable: "use3DCamera",
    ...(plugins.includes("camera-core")
      ? {
          what: `A system of the game took the name "${DRAWS_CAMERAS}" of camera-core, which draws the cameras.`,
          hint: "Give that system another name.",
        }
      : {
          hint:
            "Add this line to gwen.config.ts: modules: [camera3d()]. " +
            "With no config file, await engine.use(CameraCorePlugin()) before the first scene.",
        }),
  });
}

/**
 * Dev, before the camera entity: refuses `use3DCamera()` on an engine that no camera-core will draw for.
 * Nothing else reports it: the camera is made, and no picture has it.
 *
 * @throws {GwenPluginNotFoundError} `CORE:PLUGIN_NOT_FOUND`.
 */
export function requireCameraCore(engine: CheckedEngine): void {
  if (installsAreOver(engine)) check(engine);
}

/**
 * Dev, once the camera is made: the same check at `engine:start`, for the setup of a plugin or a system
 * before the start (the `plugins` of `gwen.config.ts` install before its modules). It leaves with the
 * calling scope. A throw rejects `engine.start()`.
 */
export function requireCameraCoreAtStart(engine: CheckedEngine): void {
  if (installsAreOver(engine)) return;
  const caller = getCurrentScope()?.meta.name;
  onCleanup(engine.hooks.hook("engine:start", () => check(engine, caller)));
}
