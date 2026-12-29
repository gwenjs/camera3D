/**
 * @file use3DCamera — self-contained 3D camera composable.
 *
 * Creates a camera entity, registers it, and wires cleanup automatically.
 * Works in `defineActor`, `defineScene`, and `defineSystem` setup contexts.
 *
 * @example
 * ```ts
 * const cam = use3DCamera({ projection: { type: 'perspective', fov: Math.PI / 3 } })
 * cam.followThirdPerson(playerId, { offset: { x: 0, y: 3, z: 6 } }) // behind a player that faces -Z
 * ```
 */

import { useEngine, onCleanup } from "#gwen/core";
import { useService } from "#gwen/system";
import {
  Camera,
  CameraBounds,
  CameraErrorCodes,
  CameraViewportNotFoundError,
  setCameraViewport,
} from "@gwenjs/camera-core";
import { cameraBoundsOf } from "./bounds.js";
import { applyClockOption, assertClockOption } from "./clock.js";
import { createCamera3DHandle } from "./camera3d-handle.js";
import { requireCameraCore, requireCameraCoreAtStart } from "./require-camera-core.js";
import type { Camera3DHandle, Use3DCameraOpts } from "./types.js";

/**
 * Create a 3D camera bound to `opts.viewport` (default: `'main'`).
 *
 * The camera entity is destroyed automatically when the enclosing context
 * (actor, scene, or system) is torn down via `onCleanup`.
 *
 * @param opts - Initial viewport, projection, priority, and position settings.
 * @returns A `Camera3DHandle` used to control the created camera entity.
 * @throws {CameraViewportNotFoundError} if the viewport is not registered.
 * @throws {GwenPluginNotFoundError} In dev, when camera-core is not installed.
 * @throws {CameraInvalidClockError} In dev, when `opts.clock` is not `"sim"` or `"real"`.
 * @throws {GwenError} `CAMERA3D:INVALID_BOUNDS` in dev, when a side of `opts.bounds` is no place for a camera.
 */
export function use3DCamera(opts: Use3DCameraOpts = {}): Camera3DHandle {
  const engine = useEngine();
  const viewports = useService("viewportManager");
  const viewportId = opts.viewport ?? "main";
  const log = engine.logger.child("camera3d:use3DCamera");

  if (!viewports.get(viewportId)) {
    const err = new CameraViewportNotFoundError(viewportId);
    log.error(`[${CameraErrorCodes.VIEWPORT_NOT_FOUND}] ${err.message} — ${err.hint}`);
    throw err;
  }

  const proj = opts.projection;
  const isPerspective = proj?.type !== "orthographic";
  if (typeof __GWEN_DEV__ !== "undefined" ? __GWEN_DEV__ : true) {
    assertClockOption(opts.clock, "use3DCamera");
    requireCameraCore(engine);
  }

  const bounds = opts.bounds && cameraBoundsOf(opts.bounds, "use3DCamera");

  const id = engine.createEntity();
  // Registered before anything is written: a failure below leaves no camera behind.
  onCleanup(() => {
    engine.destroyEntity(id);
  });

  engine.addComponent(id, Camera, {
    active: 1,
    priority: opts.priority ?? 0,
    projectionType: isPerspective ? 1 : 0,
    zoom: proj?.zoom ?? 1,
    fov: proj?.fov ?? Math.PI / 3,
    near: proj?.near ?? (isPerspective ? 0.1 : -1),
    far: proj?.far ?? (isPerspective ? 1000 : 1),
    x: opts.position?.x ?? 0,
    y: opts.position?.y ?? 0,
    z: opts.position?.z ?? 0,
    noPlace: opts.position ? 0 : 1, // 1: camera-core puts it on the first pose it follows
    rotX: 0,
    rotY: 0,
    rotZ: 0,
  });

  setCameraViewport(engine, id, viewportId);
  applyClockOption(engine, id, opts.clock);
  if (bounds) engine.addComponent(id, CameraBounds, bounds);
  if (typeof __GWEN_DEV__ !== "undefined" ? __GWEN_DEV__ : true) requireCameraCoreAtStart(engine);

  return createCamera3DHandle(id, engine, engine.logger.child("camera3d:handle"));
}
