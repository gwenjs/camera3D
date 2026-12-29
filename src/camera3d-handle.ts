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
import type { Vec3 } from "@gwenjs/math";
import { LookAtTarget, NO_TARGET, OrbitBehavior } from "./components.js";
import { aimFirst } from "./first-aim.js";
import type { Camera3DHandle, Box } from "./types.js";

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
      const cam = engine.getComponent(id, Camera)!;
      engine.addComponent(id, Camera, { ...cam, x, y, z, noPlace: 0 });
    },

    playPath(waypoints, opts) {
      if (waypoints.length === 0) {
        const err = new CameraEmptyPathError();
        log.error(`[${CameraErrorCodes.EMPTY_PATH}] ${err.message} — ${err.hint}`);
        throw err;
      }
      clearCameraFollow(engine, id);
      setCameraPath(engine, id, { waypoints, opts: opts ?? {}, elapsed: 0 });
      engine.addComponent(id, CameraPath, { index: 0, progress: 0 });
    },

    setBounds(box: Box | null) {
      if (box === null) {
        engine.removeComponent(id, CameraBounds);
      } else {
        engine.addComponent(id, CameraBounds, {
          minX: box.x,
          minY: box.y,
          minZ: box.z,
          maxX: box.x + box.width,
          maxY: box.y + box.height,
          maxZ: box.z + box.depth,
          // Always written: `addComponent` keeps a field that it does not get.
          holds: box.holds === "center" ? 1 : 0,
        });
      }
      aimFirst(engine, id);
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
      const cam = engine.getComponent(id, Camera)!;
      engine.addComponent(id, Camera, { ...cam, active: 1 });
      aimFirst(engine, id);
    },
    deactivate() {
      const cam = engine.getComponent(id, Camera)!;
      engine.addComponent(id, Camera, { ...cam, active: 0 });
    },

    // ── 3D-specific behaviours ─────────────────────────────────────────────

    followThirdPerson(targetId, opts) {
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
            fixedX: (lookAt as Vec3).x,
            fixedY: (lookAt as Vec3).y,
            fixedZ: (lookAt as Vec3).z,
            syncRotation: 0,
          });
        }
        aimFirst(engine, id);
      } else {
        engine.removeComponent(id, LookAtTarget);
      }
    },

    firstPerson(targetId, opts) {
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
      aimFirst(engine, id);
    },

    orbit(opts) {
      clearCameraFollow(engine, id);
      engine.removeComponent(id, LookAtTarget);
      clearCameraPath(engine, id);
      // Read before the component is rewritten: an omitted angle keeps the current one.
      const previousOrbit = engine.getComponent(id, OrbitBehavior);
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
      const orbit = engine.getComponent(id, OrbitBehavior);
      return orbit?.angle;
    },

    setOrbitAngle(angle) {
      const orbit = engine.getComponent(id, OrbitBehavior);
      if (!orbit) {
        log.warn("setOrbitAngle() ignored: the camera does not orbit, call orbit() first");
        return;
      }
      engine.addComponent(id, OrbitBehavior, { ...orbit, angle });
    },

    lookAt(target) {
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
          fixedX: (target as Vec3).x,
          fixedY: (target as Vec3).y,
          fixedZ: (target as Vec3).z,
          syncRotation: 0,
        });
      }
      aimFirst(engine, id);
    },

    setRotation(x, y, z) {
      const cam = engine.getComponent(id, Camera)!;
      engine.addComponent(id, Camera, { ...cam, rotX: x, rotY: y, rotZ: z });
    },

    setFov(fov) {
      const cam = engine.getComponent(id, Camera)!;
      engine.addComponent(id, Camera, { ...cam, fov });
    },

    setZoom(zoom) {
      const cam = engine.getComponent(id, Camera)!;
      engine.addComponent(id, Camera, { ...cam, zoom });
    },
  };
}
