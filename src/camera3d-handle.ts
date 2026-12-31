/**
 * @file createCamera3DHandle — factory for Camera3DHandle.
 *
 * Mutates ECS components directly. Changes take effect on the next
 * Camera3DExtensionSystem + CameraSystem tick.
 */

import { unpackEntityId } from "@gwenjs/schema";
import type { EntityId, GwenPluginEngine, IGwenLogger } from "@gwenjs/schema";
import {
  Camera,
  CameraBounds,
  CameraPath,
  CameraErrorCodes,
  CameraNotACameraError,
  CameraViewportNotFoundError,
  CameraEmptyPathError,
  addCameraShake,
  clearCameraFollow,
  clearCameraPath,
  setCameraFollow,
  setCameraPath,
  setCameraViewport,
} from "@gwenjs/camera-core";
import type { FollowOpts } from "@gwenjs/camera-core";
import { getComponentAfterPendingOps, isAliveAfterPendingOps } from "#gwen/core";
import { cameraBoundsOf } from "./bounds.js";
import { LookAtTarget, NO_TARGET, OrbitBehavior } from "./components.js";
import { aims, requireCamera3D } from "./require-camera3d.js";
import type { Bounds, Camera3DHandle } from "./types.js";

/**
 * Create a handle that controls the 3D camera entity `id`.
 *
 * @param id     - The camera entity id.
 * @param engine - The engine instance (for viewport validation and logging).
 * @param log    - A scoped child logger.
 * @returns A handle exposing high-level 3D camera controls for the entity.
 */
export function createCamera3DHandle(
  id: EntityId,
  engine: GwenPluginEngine,
  log: IGwenLogger,
): Camera3DHandle {
  function getViewports() {
    return engine.inject("viewportManager");
  }

  /**
   * Follow the 3D transform of `targetId`, whatever the projection: camera-core would read the 2D
   * transform for an orthographic camera. Throws before it writes anything, so each caller calls it
   * before it removes a look-at or an orbit.
   */
  function followTransform(targetId: EntityId, opts: FollowOpts | undefined): void {
    setCameraFollow(engine, id, targetId, { ...opts, source: "3d" });
  }

  /**
   * Refuses `call` on a live entity with no `Camera`: the write would make a camera full of `NaN`.
   * A destroyed entity passes, and nothing is written: a cleanup can call `deactivate()`. Both reads
   * count what an open query loop holds back, so a call answers the same in a loop and out of it.
   */
  function refuseNoCamera(call: string): void {
    if (getComponentAfterPendingOps(engine, id, Camera) !== undefined) return;
    if (isAliveAfterPendingOps(engine, id)) throw new CameraNotACameraError(id, call);
  }

  return {
    // ── Shared behaviours ──────────────────────────────────────────────────

    follow(targetId, opts) {
      followTransform(targetId, opts);
      engine.removeComponent(id, LookAtTarget);
      engine.removeComponent(id, OrbitBehavior);
    },

    setPosition(x, y, z) {
      clearCameraFollow(engine, id);
      engine.removeComponent(id, LookAtTarget);
      engine.removeComponent(id, OrbitBehavior);
      clearCameraPath(engine, id);
      engine.addComponent(id, Camera, { x, y, z, noPlace: 0 });
    },

    playPath(waypoints, opts) {
      if (waypoints.length === 0) {
        const err = new CameraEmptyPathError();
        log.error(`[${CameraErrorCodes.EMPTY_PATH}] ${err.message} — ${err.hint}`);
        throw err;
      }
      if ((typeof __GWEN_DEV__ !== "undefined" ? __GWEN_DEV__ : true) && aims(waypoints))
        requireCamera3D(engine, id, "playPath", "The lookAt of a waypoint");
      clearCameraFollow(engine, id);
      setCameraPath(engine, id, { waypoints, opts: opts ?? {}, elapsed: 0 });
      engine.addComponent(id, CameraPath, { index: 0, progress: 0 });
      engine.removeComponent(id, OrbitBehavior);
    },

    setBounds(bounds: Bounds | null) {
      if (bounds === null) engine.removeComponent(id, CameraBounds);
      else engine.addComponent(id, CameraBounds, cameraBoundsOf(bounds, "setBounds"));
    },

    setViewport(viewportId) {
      const viewports = getViewports();
      if (!viewports.get(viewportId)) {
        const err = new CameraViewportNotFoundError(viewportId);
        log.error(`[${CameraErrorCodes.VIEWPORT_NOT_FOUND}] ${err.message} — ${err.hint}`);
        throw err;
      }
      setCameraViewport(engine, id, viewportId);
    },

    shake(intensity, opts) {
      addCameraShake(engine, id, intensity, opts);
    },

    activate() {
      refuseNoCamera("activate");
      engine.addComponent(id, Camera, { active: 1 });
    },
    deactivate() {
      refuseNoCamera("deactivate");
      engine.addComponent(id, Camera, { active: 0 });
    },

    // ── 3D-specific behaviours ─────────────────────────────────────────────

    followThirdPerson(targetId, opts) {
      if ((typeof __GWEN_DEV__ !== "undefined" ? __GWEN_DEV__ : true) && opts?.lookAt !== undefined)
        requireCamera3D(engine, id, "followThirdPerson", "The lookAt option");
      // Forward is -Z: `z: 6` in the heading space of the target is behind it.
      followTransform(targetId, {
        lerp: opts?.lerp ?? 0.08,
        offset: opts?.offset ?? { x: 0, y: 3, z: 6 },
        offsetSpace: opts?.offsetSpace ?? "heading",
      });
      engine.removeComponent(id, OrbitBehavior);
      if (opts?.lookAt !== undefined) {
        const lookAt = opts.lookAt;
        if (typeof lookAt === "bigint") {
          engine.addComponent(id, LookAtTarget, {
            entityId: unpackEntityId(lookAt),
            fixedX: 0,
            fixedY: 0,
            fixedZ: 0,
            syncRotation: 0,
          });
        } else {
          engine.addComponent(id, LookAtTarget, {
            entityId: NO_TARGET,
            fixedX: lookAt.x,
            fixedY: lookAt.y,
            fixedZ: lookAt.z,
            syncRotation: 0,
          });
        }
      } else {
        engine.removeComponent(id, LookAtTarget);
      }
    },

    firstPerson(targetId, opts) {
      if (typeof __GWEN_DEV__ !== "undefined" ? __GWEN_DEV__ : true)
        requireCamera3D(engine, id, "firstPerson");
      // The eye turns with the target: its offset is in the heading space.
      followTransform(targetId, {
        lerp: 1, // instant
        offset: opts?.eyeOffset ?? { x: 0, y: 1.7, z: 0 },
        offsetSpace: "heading",
      });
      engine.removeComponent(id, OrbitBehavior);
      engine.addComponent(id, LookAtTarget, {
        entityId: unpackEntityId(targetId),
        fixedX: 0,
        fixedY: 0,
        fixedZ: 0,
        syncRotation: 1,
      });
    },

    orbit(opts) {
      if (typeof __GWEN_DEV__ !== "undefined" ? __GWEN_DEV__ : true)
        requireCamera3D(engine, id, "orbit");
      clearCameraFollow(engine, id);
      engine.removeComponent(id, LookAtTarget);
      clearCameraPath(engine, id);
      // Read before the component is rewritten: an omitted angle keeps the current one.
      const previousOrbit = getComponentAfterPendingOps(engine, id, OrbitBehavior);
      engine.addComponent(id, OrbitBehavior, {
        targetX: opts.target.x,
        targetY: opts.target.y,
        targetZ: opts.target.z,
        radius: opts.radius,
        speed: opts.speed,
        elevation: opts.elevation,
        autoRotate: opts.autoRotate ? 1 : 0,
        angle: opts.angle ?? previousOrbit?.angle ?? 0,
      });
    },

    getOrbitAngle() {
      const orbit = getComponentAfterPendingOps(engine, id, OrbitBehavior);
      return orbit?.angle;
    },

    setOrbitAngle(angle) {
      const orbit = getComponentAfterPendingOps(engine, id, OrbitBehavior);
      if (!orbit) {
        log.warn("setOrbitAngle() ignored: the camera does not orbit, call orbit() first");
        return;
      }
      engine.addComponent(id, OrbitBehavior, { ...orbit, angle });
    },

    lookAt(target) {
      if (typeof __GWEN_DEV__ !== "undefined" ? __GWEN_DEV__ : true)
        requireCamera3D(engine, id, "lookAt");
      engine.removeComponent(id, OrbitBehavior);
      if (typeof target === "bigint") {
        engine.addComponent(id, LookAtTarget, {
          entityId: unpackEntityId(target),
          fixedX: 0,
          fixedY: 0,
          fixedZ: 0,
          syncRotation: 0,
        });
      } else {
        engine.addComponent(id, LookAtTarget, {
          entityId: NO_TARGET,
          fixedX: target.x,
          fixedY: target.y,
          fixedZ: target.z,
          syncRotation: 0,
        });
      }
    },

    setRotation(x, y, z) {
      refuseNoCamera("setRotation");
      engine.addComponent(id, Camera, { rotX: x, rotY: y, rotZ: z });
    },

    setFov(fov) {
      refuseNoCamera("setFov");
      engine.addComponent(id, Camera, { fov });
    },

    setZoom(zoom) {
      refuseNoCamera("setZoom");
      engine.addComponent(id, Camera, { zoom });
    },
  };
}
