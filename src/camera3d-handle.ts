/**
 * @file createCamera3DHandle — factory for Camera3DHandle.
 *
 * Mutates ECS components directly. Changes take effect on the next
 * Camera3DExtensionSystem + CameraSystem tick.
 */

import { unpackEntityId } from "@gwenjs/core";
import type { GwenEngine, EntityId } from "@gwenjs/core";
import type { IGwenLogger } from "@gwenjs/core";
import {
  Camera,
  FollowTarget,
  CameraBounds,
  CameraShake,
  CameraPath,
  CameraErrorCodes,
  CameraViewportNotFoundError,
  CameraEmptyPathError,
  clearCameraPath,
  setCameraPath,
  setCameraViewport,
} from "@gwenjs/camera-core";
import type { Vec3 } from "@gwenjs/math";
import { LookAtTarget, NO_TARGET, OrbitBehavior } from "./components.js";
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
  engine: GwenEngine,
  log: IGwenLogger,
): Camera3DHandle {
  function getViewports() {
    return engine.inject("viewportManager");
  }

  return {
    // ── Shared behaviours ──────────────────────────────────────────────────

    follow(targetId, opts) {
      clearCameraPath(engine, id);
      engine.removeComponent(id, LookAtTarget);
      engine.removeComponent(id, OrbitBehavior);
      engine.addComponent(id, FollowTarget, {
        entityId: unpackEntityId(targetId),
        lerp: opts?.lerp ?? 0.1,
        offsetX: opts?.offset?.x ?? 0,
        offsetY: opts?.offset?.y ?? 0,
        offsetZ: opts?.offset?.z ?? 0,
      });
    },

    setPosition(x, y, z) {
      engine.removeComponent(id, FollowTarget);
      engine.removeComponent(id, LookAtTarget);
      engine.removeComponent(id, OrbitBehavior);
      clearCameraPath(engine, id);
      const cam = engine.getComponent(id, Camera)!;
      engine.addComponent(id, Camera, { ...cam, x, y, z });
    },

    playPath(waypoints, opts) {
      if (waypoints.length === 0) {
        const err = new CameraEmptyPathError();
        log.error(`[${CameraErrorCodes.EMPTY_PATH}] ${err.message} — ${err.hint}`);
        throw err;
      }
      engine.removeComponent(id, FollowTarget);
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
        });
      }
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
      const decay = opts?.decay ?? 0.8;
      const maxAngle = opts?.maxAngle ?? 10;
      const current = engine.getComponent(id, CameraShake);
      if (!current || current.trauma === 0) {
        engine.addComponent(id, CameraShake, {
          trauma: Math.min(1, intensity),
          decay,
          maxX: maxAngle,
          maxY: maxAngle,
        });
      } else {
        engine.addComponent(id, CameraShake, {
          ...current,
          decay,
          maxX: maxAngle,
          maxY: maxAngle,
          trauma: Math.min(1, current.trauma + intensity),
        });
      }
    },

    activate() {
      const cam = engine.getComponent(id, Camera)!;
      engine.addComponent(id, Camera, { ...cam, active: 1 });
    },
    deactivate() {
      const cam = engine.getComponent(id, Camera)!;
      engine.addComponent(id, Camera, { ...cam, active: 0 });
    },

    // ── 3D-specific behaviours ─────────────────────────────────────────────

    followThirdPerson(targetId, opts) {
      engine.removeComponent(id, OrbitBehavior);
      const offset = opts?.offset ?? { x: 0, y: 3, z: -6 };
      engine.addComponent(id, FollowTarget, {
        entityId: unpackEntityId(targetId),
        lerp: opts?.lerp ?? 0.08,
        offsetX: offset.x,
        offsetY: offset.y,
        offsetZ: offset.z,
      });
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
      } else {
        engine.removeComponent(id, LookAtTarget);
      }
    },

    firstPerson(targetId, opts) {
      engine.removeComponent(id, OrbitBehavior);
      const eyeOffset = opts?.eyeOffset ?? { x: 0, y: 1.7, z: 0 };
      engine.addComponent(id, FollowTarget, {
        entityId: unpackEntityId(targetId),
        lerp: 1, // instant
        offsetX: eyeOffset.x,
        offsetY: eyeOffset.y,
        offsetZ: eyeOffset.z,
      });
      engine.addComponent(id, LookAtTarget, {
        entityId: unpackEntityId(targetId),
        fixedX: 0,
        fixedY: 0,
        fixedZ: 0,
        syncRotation: 1,
      });
    },

    orbit(opts) {
      engine.removeComponent(id, FollowTarget);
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
