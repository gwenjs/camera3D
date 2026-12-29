// src/camera3d-extension-system.ts
/**
 * @file Camera3DExtensionSystem — applies look-at and orbit transforms.
 *
 * Runs on `engine:before-update` (`dt` in seconds), through `onBeforeUpdate` for the system and
 * `engine.hooks` for the plugin, so Camera.rotX/Y/Z and Camera.x/y/z are ready when CameraSystem
 * runs in `onAfterUpdate`. The first aim of a camera with no place (`first-aim.ts`) runs on
 * `engine:update`.
 *
 * Rotation convention (the one `writeCameraViews` reads): rotation (0, 0, 0) looks toward -Z, the
 * Euler order is YXZ, and a positive rotX pitches the view up.
 *
 * Look-at math:
 *   direction = normalize(target - camera_position)
 *   rotY = atan2(-direction.x, -direction.z)
 *   rotX = asin(direction.y)
 *
 * Orbit math (spherical coordinates):
 *   x = target.x + radius * sin(angle) * cos(elevation)
 *   y = target.y + radius * sin(elevation)
 *   z = target.z + radius * cos(angle) * cos(elevation)
 */

import { defineSystem, onBeforeUpdate, onUpdate, useQuery } from "#gwen/system";
import { createEntityId, unpackEntityId } from "@gwenjs/schema";
import { useEngine } from "#gwen/core";
import {
  Camera,
  CameraFollowTargetNoTransformError,
  CameraPath,
  CameraTargetStatus,
  getCameraPath,
  getCameraTargetReader,
  getRealClockCameras,
} from "@gwenjs/camera-core";
import { quatToEuler } from "@gwenjs/math";
import type { Vec3 } from "@gwenjs/math";
import type { TransformSample3D, EntityId, GwenPluginEngine } from "@gwenjs/schema";
import { LookAtTarget, NO_TARGET, OrbitBehavior } from "./components.js";
import { createFirstAimFrame } from "./first-aim.js";

function normalize(x: number, y: number, z: number): [number, number, number] {
  const len = Math.sqrt(x * x + y * y + z * z);
  if (len === 0) return [0, 0, -1];
  return [x / len, y / len, z / len];
}

/** Same signature as `engine.createQuery` and `useQuery`. */
export type CreateQuery = GwenPluginEngine["createQuery"];

/** The rows of a camera chunk: `read` asks the camera id only when it finds a loss. */
interface CameraRows {
  entityId(row: number): EntityId;
}

/** The lost target a camera already told about. */
interface Loss {
  index: number;
  generation: number;
  /** Last frame the camera still looked at it: an older record is dropped when the frame ends. */
  frame: number;
}

/** One `camera3d:look-at-lost` payload, emitted when the frame ends. */
interface LookAtLost {
  cameraId: EntityId;
  targetId: EntityId;
  reason: "destroyed" | "no-transform" | "dormant";
}

/** The `camera3d:look-at-lost` reason of a reader status that loses the target, else undefined. */
function lostReason(status: CameraTargetStatus): LookAtLost["reason"] | undefined {
  if (status === CameraTargetStatus.Gone) return "destroyed";
  if (status === CameraTargetStatus.NoTransform) return "no-transform";
  if (status === CameraTargetStatus.Dormant) return "dormant";
  return undefined;
}

/**
 * Builds the three queries (orbit, look-at, path) with `createQuery` and returns the frame that
 * transforms them. A look-at target is read through the camera-core target reader: its pose is the
 * 3D transform, never its `Camera`. `dt` is in seconds.
 */
function createExtensionFrame(
  engine: GwenPluginEngine,
  createQuery: CreateQuery,
): (dt: number) => void {
  const orbitQuery = createQuery([Camera, OrbitBehavior]);
  const lookAtQuery = createQuery([Camera, LookAtTarget]);
  const pathQuery = createQuery([Camera, CameraPath]);
  const targets = getCameraTargetReader(engine);
  // One pose for the whole frame: `read` overwrites it, nothing is allocated per camera.
  const pose: TransformSample3D = {
    x: 0,
    y: 0,
    z: 0,
    qx: 0,
    qy: 0,
    qz: 0,
    qw: 1,
    scaleX: 1,
    scaleY: 1,
    scaleZ: 1,
  };
  // The lost target each camera told about, by camera: one map per source, as a camera can hold a
  // `LookAtTarget` and a `CameraPath` at once. Empty in the steady state.
  const lookAtLosses = new Map<EntityId, Loss>();
  const pathLosses = new Map<EntityId, Loss>();
  const lostEvents: LookAtLost[] = [];
  let frame = 0;

  /**
   * Reads the 3D pose of the entity `index, generation`, target of the camera at `row` of `rows`,
   * into `pose`. Returns true when `pose` holds it; on false the caller keeps the rotation.
   * A destroyed target or a recycled slot (`Gone`), a live entity with no 3D transform
   * (`NoTransform`) and a pooled actor its pool released (`Dormant`) are a loss, told once per
   * camera, source and target in `losses`, the map of the source (look-at or path) that asks: a
   * `camera3d:look-at-lost` payload, plus one `CAMERA:FOLLOW_TARGET_NO_TRANSFORM` log for no
   * transform only. A dormant target gives no log, and the camera turns toward it again once the
   * pool acquires it: the loss record is forgotten when the camera stops reading it. A pose not
   * committed yet (`Pending`) or a status this version does not know is not a loss.
   */
  const read = (
    rows: CameraRows,
    row: number,
    index: number,
    generation: number,
    losses: Map<EntityId, Loss>,
  ): boolean => {
    const status = targets.read3D(index, generation, pose);
    if (status === CameraTargetStatus.Ok) return true;
    const reason = lostReason(status);
    // Pending, or a status this version does not know: not a loss.
    if (reason === undefined) return false;
    const cameraId = rows.entityId(row);
    const record = losses.get(cameraId);
    if (record !== undefined && record.index === index && record.generation === generation) {
      // Already told: the camera still looks at it.
      record.frame = frame;
      return false;
    }
    losses.set(cameraId, { index, generation, frame });
    const targetId = createEntityId(index, generation);
    lostEvents.push({ cameraId, targetId, reason });
    if (reason === "no-transform") {
      const error = new CameraFollowTargetNoTransformError(cameraId, targetId, "3d");
      engine.logger.error(error.message, { code: error.code });
    }
    return false;
  };

  /** Forgets a loss the camera no longer looks at, so looking back at it tells it again. */
  const dropStale = (record: Loss, cameraId: EntityId, losses: Map<EntityId, Loss>): void => {
    if (record.frame !== frame) losses.delete(cameraId);
  };

  // The cameras on real time (`clock: "real"`), live. Empty while the real clock is off.
  const real = getRealClockCameras(engine);

  // `dt` is in seconds: the simulation step, 0 while the game is held or at `timeScale` 0.
  return (dt) => {
    frame += 1;

    // ── OrbitBehavior ────────────────────────────────────────────────────────

    for (const chunk of orbitQuery) {
      const orbit = chunk.get(OrbitBehavior);
      const cam = chunk.get(Camera);

      for (let row = 0; row < chunk.count; row += 1) {
        const targetX = orbit.targetX[row]!;
        const targetY = orbit.targetY[row]!;
        const targetZ = orbit.targetZ[row]!;
        const radius = orbit.radius[row]!;
        const elevation = orbit.elevation[row]!;

        // A camera on the real clock turns on real time, like its follow, path and shake.
        const step =
          real.size > 0 && real.has(chunk.entityId(row)) ? engine.time.realDeltaTime : dt;
        const newAngle =
          orbit.autoRotate[row] === 1
            ? orbit.angle[row]! + orbit.speed[row]! * step
            : orbit.angle[row]!;

        const x = targetX + radius * Math.sin(newAngle) * Math.cos(elevation);
        const y = targetY + radius * Math.sin(elevation);
        const z = targetZ + radius * Math.cos(newAngle) * Math.cos(elevation);

        // Look at the orbit target
        const [nx, ny, nz] = normalize(targetX - x, targetY - y, targetZ - z);

        orbit.angle[row] = newAngle;
        cam.x[row] = x;
        cam.y[row] = y;
        cam.z[row] = z;
        cam.noPlace[row] = 0; // an orbit gives the camera a place
        cam.rotX[row] = Math.asin(ny);
        cam.rotY[row] = Math.atan2(-nx, -nz);
      }
    }

    // ── LookAtTarget ─────────────────────────────────────────────────────────

    for (const chunk of lookAtQuery) {
      let lookAt = chunk.get(LookAtTarget);
      let cam = chunk.get(Camera);

      for (let row = 0; row < chunk.count; row += 1) {
        let tx: number;
        let ty: number;
        let tz: number;

        const index = lookAt.entityId.index[row]!;
        const generation = lookAt.entityId.generation[row]!;

        if (index === NO_TARGET.index && generation === NO_TARGET.generation) {
          tx = lookAt.fixedX[row]!;
          ty = lookAt.fixedY[row]!;
          tz = lookAt.fixedZ[row]!;
        } else {
          const found = read(chunk, row, index, generation, lookAtLosses);
          // A read can touch wasm memory and detach the views taken before it: take the chunk
          // views again after it, whatever it returned.
          lookAt = chunk.get(LookAtTarget);
          cam = chunk.get(Camera);
          // Target lost or pose not committed yet: the rotation stays as it is.
          if (!found) continue;
          if (lookAt.syncRotation[row] === 1) {
            // first-person: copy pitch, yaw and roll of the target transform (YXZ, like the view)
            const turn = quatToEuler({ x: pose.qx, y: pose.qy, z: pose.qz, w: pose.qw });
            cam.rotX[row] = turn.x;
            cam.rotY[row] = turn.y;
            cam.rotZ[row] = turn.z;
            continue;
          }
          tx = pose.x;
          ty = pose.y;
          tz = pose.z;
        }

        const [nx, ny, nz] = normalize(tx - cam.x[row]!, ty - cam.y[row]!, tz - cam.z[row]!);
        cam.rotY[row] = Math.atan2(-nx, -nz);
        cam.rotX[row] = Math.asin(ny);
      }
    }

    // ── CameraPath — 3D waypoint look-at and fov ─────────────────────────────

    for (const chunk of pathQuery) {
      let path = chunk.get(CameraPath);
      let cam = chunk.get(Camera);

      for (let row = 0; row < chunk.count; row += 1) {
        const pathData = getCameraPath(engine, chunk.entityId(row));
        if (!pathData) continue;

        const wp = pathData.waypoints[path.index[row]!];
        if (!wp) continue;

        // Apply fov interpolation if the waypoint declares one
        if (wp.fov !== undefined) {
          cam.fov[row] = wp.fov;
        }

        // Apply look-at if the waypoint declares one
        if (wp.lookAt !== undefined) {
          const target = wp.lookAt;
          let tx: number;
          let ty: number;
          let tz: number;

          if (typeof target === "bigint") {
            const { index, generation } = unpackEntityId(target);
            const found = read(chunk, row, index, generation, pathLosses);
            // Same as the look-at loop: take the chunk views again after the read.
            path = chunk.get(CameraPath);
            cam = chunk.get(Camera);
            // Target lost or pose not committed yet: the rotation stays as it is.
            if (!found) continue;
            tx = pose.x;
            ty = pose.y;
            tz = pose.z;
          } else {
            tx = (target as Vec3).x;
            ty = (target as Vec3).y;
            tz = (target as Vec3).z;
          }

          const [nx, ny, nz] = normalize(tx - cam.x[row]!, ty - cam.y[row]!, tz - cam.z[row]!);
          cam.rotY[row] = Math.atan2(-nx, -nz);
          cam.rotX[row] = Math.asin(ny);
        }
      }
    }

    // ── Look-at targets lost this frame ──────────────────────────────────────

    if (lookAtLosses.size > 0) lookAtLosses.forEach(dropStale);
    if (pathLosses.size > 0) pathLosses.forEach(dropStale);
    for (const lost of lostEvents) {
      void engine.hooks.callHook("camera3d:look-at-lost", lost);
    }
    lostEvents.length = 0;
  };
}

/**
 * Registers the extension frame on `engine.hooks`, for a plugin `setup`. The scoped hooks of the
 * setup engine remove it on `unuse` and on `stop`.
 */
export function installCamera3DExtension(engine: GwenPluginEngine): void {
  // The plugin queries live until `engine:stop` (no public release API).
  engine.hooks.hook(
    "engine:before-update",
    createExtensionFrame(engine, (components, key) => engine.createQuery(components, key)),
  );
  engine.hooks.hook(
    "engine:update",
    createFirstAimFrame(engine, (components, key) => engine.createQuery(components, key)),
  );
}

/**
 * 3D camera extension system.
 *
 * Processes `OrbitBehavior`, `LookAtTarget`, and camera path waypoint look-at transformations
 * before the main `CameraSystem` runs. Computes rotation and position for orbiting and
 * look-at cameras each frame. The three loops are chunk loops: they read and write the
 * component columns in place.
 */
export const Camera3DExtensionSystem = defineSystem("Camera3DExtensionSystem", () => {
  const engine = useEngine();
  onBeforeUpdate(createExtensionFrame(engine, useQuery));
  onUpdate(createFirstAimFrame(engine, useQuery));
});
