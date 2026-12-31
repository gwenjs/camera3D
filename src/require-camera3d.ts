import { CameraPath, getCameraPath } from "@gwenjs/camera-core";
import type { CameraWaypoint } from "@gwenjs/camera-core";
import { tryUseEngine } from "@gwenjs/kit";
import type { EntityId, GwenEngineBase, GwenPluginEngine } from "@gwenjs/schema";
import { GwenPluginNotFoundError } from "@gwenjs/schema";
import { LookAtTarget, OrbitBehavior } from "./components.js";
import { installsAreOver } from "./require-camera-core.js";
import type { CheckedEngine } from "./require-camera-core.js";

/** What turns the cameras and moves the orbits: the plugin, or its system on its own. */
const FRAMES = ["@gwenjs/camera3d", "Camera3DExtensionSystem"];

/** A call that needs the frame. `part` is what needs it in the call, when the call works without. */
interface Need {
  readonly call: string;
  readonly part: string | undefined;
}

/** The last need of a camera for each thing that stays on it: a look-at, an orbit, a path. */
type Needs = Partial<Record<"look" | "orbit" | "path", Need>>;

/** The cameras of the calls made before the start, by engine. */
const waiting = new WeakMap<GwenEngineBase, Map<EntityId, Needs>>();

function check(engine: CheckedEngine, { call, part }: Need): void {
  const { plugins } = engine.getStats();
  if (FRAMES.some((name) => plugins.includes(name))) return;
  throw new GwenPluginNotFoundError({
    pluginName: "@gwenjs/camera3d",
    composable: call,
    ...(part && { what: `${part} needs the plugin "@gwenjs/camera3d", which is not installed.` }),
    hint:
      "Add this line to gwen.config.ts: modules: [camera3d()]. " +
      "With no config file, await engine.use(Camera3DPlugin()) before the first scene.",
  });
}

/** The need that stays. A later call can take the look-at or the orbit away, and the camera can be gone. */
function stays(engine: GwenPluginEngine, id: EntityId, needs: Needs): Need | undefined {
  if (needs.look && engine.hasComponent(id, LookAtTarget)) return needs.look;
  if (needs.orbit && engine.hasComponent(id, OrbitBehavior)) return needs.orbit;
  if (!engine.hasComponent(id, CameraPath)) return undefined;
  return aims(getCameraPath(engine, id)?.waypoints) ? needs.path : undefined;
}

/** Does a waypoint have a `lookAt`? camera-core plays the rest of a path. */
export function aims(waypoints: readonly CameraWaypoint[] = []): boolean {
  return waypoints.some((waypoint) => waypoint.lookAt !== undefined);
}

/** The type of a plugin's engine does not have these two, the engine has them. A hand-made one: no check. */
function isChecked(engine: GwenPluginEngine): engine is GwenPluginEngine & CheckedEngine {
  return "state" in engine && "getStats" in engine;
}

/**
 * Dev, first in a call that only the frame of `Camera3DPlugin` carries out: camera-core draws the camera
 * without it, so nothing else says that the call does nothing. Before the start, outside a scene, the
 * plugin can still come: the check waits for `engine:start`, where a throw rejects `engine.start()`.
 *
 * @throws {GwenPluginNotFoundError} `CORE:PLUGIN_NOT_FOUND`.
 */
export function requireCamera3D(
  engine: GwenPluginEngine,
  id: EntityId,
  call: string,
  part?: string,
): void {
  // An engine that stops removes its plugins one by one: a last call has nothing to turn.
  if (!isChecked(engine) || engine.state === "stopping") return;
  if (installsAreOver(engine)) return check(engine, { call, part });
  // Not the engine of a `setup`: a throw in its hook stops that plugin, not the start. And not the
  // engine in context, which can be another one: `run()` gives the whole engine of this camera.
  const whole = engine.run(() => tryUseEngine()) ?? engine;
  let cameras = waiting.get(whole);
  if (cameras === undefined) {
    const made = new Map<EntityId, Needs>();
    cameras = made;
    waiting.set(whole, made);
    const remove = whole.hooks.hook("engine:start", () => {
      for (const [camera, needs] of made) {
        const need = stays(engine, camera, needs);
        if (need) check(engine, need);
      }
      remove();
      waiting.delete(whole);
    });
  }
  const kind = call === "orbit" ? "orbit" : call === "playPath" ? "path" : "look";
  cameras.set(id, { ...cameras.get(id), [kind]: { call, part } });
}
