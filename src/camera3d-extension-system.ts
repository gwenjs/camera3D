// src/camera3d-extension-system.ts
/**
 * @file Camera3DExtensionSystem — applies look-at and orbit transforms.
 *
 * The orbit and the fov of a path run on `engine:before-update` (`dt` in seconds), so they are ready
 * when CameraSystem runs in `onAfterUpdate`. The look-at runs inside CameraSystem, as a camera
 * adjuster: it aims from the place that the camera has in this pass, whatever gave it.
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

import {
  defineSystem,
  onAfterUpdate,
  onBeforeUpdate,
  useComponentLookup,
  useQuery,
} from "#gwen/system";
import { uncheckedAt } from "@gwenjs/kit";
import { createEntityId, entityGeneration, entityIndex, unpackEntityId } from "@gwenjs/schema";
import { useEngine } from "#gwen/core";
import {
  addCameraAdjuster,
  Camera,
  CameraFollowTargetNoTransformError,
  CameraPath,
  CameraTargetStatus,
  getCameraPath,
  getCameraTargetReader,
  getRealClockCameras,
} from "@gwenjs/camera-core";
import type { AdjustedCamera, CameraPathData, CameraWaypoint } from "@gwenjs/camera-core";
import { quatToEuler } from "@gwenjs/math";
import type { Vec3 } from "@gwenjs/math";
import type { TransformSample3D, EntityId, GwenPluginEngine } from "@gwenjs/schema";
import { LookAtTarget, NO_TARGET, OrbitBehavior } from "./components.js";

function normalize(x: number, y: number, z: number): [number, number, number] {
  const len = Math.sqrt(x * x + y * y + z * z);
  if (len === 0) return [0, 0, -1];
  return [x / len, y / len, z / len];
}

/** Same signature as `engine.createQuery` and `useQuery`. */
export type CreateQuery = GwenPluginEngine["createQuery"];

/** Turns `camera`. A turn that is not a number (a `NaN` in a point or a pose) keeps the last one. */
function turn(camera: AdjustedCamera, x: number, y: number, z: number): void {
  if (!Number.isFinite(x + y + z)) return;
  camera.rotX = x;
  camera.rotY = y;
  camera.rotZ = z;
}

/** Turns `camera` toward `point` from its place in this pass. The roll stays. */
function aim(camera: AdjustedCamera, point: Vec3): void {
  const [x, y, z] = normalize(point.x - camera.x, point.y - camera.y, point.z - camera.z);
  turn(camera, Math.asin(y), Math.atan2(-x, -z), camera.rotZ);
}

/** The lost target a camera already told about. */
interface Loss {
  index: number;
  generation: number;
  /** Last pass the camera still looked at it: an older record is dropped when the pass ends. */
  frame: number;
}

/** The waypoint that a camera plays in a step, its path, and its time and rotation before the pass. */
interface Played {
  path: CameraPathData;
  elapsed: number;
  waypoint: CameraWaypoint;
  rotation: readonly number[];
}

/** One `camera3d:look-at-lost` payload, emitted when the pass ends. */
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
 * Adds the look-at of the cameras (component and path waypoint) and returns the two frames of the
 * extension: `before` moves the orbits and sets the fov of the paths, `after` tells the lost
 * targets. A target is read through the camera-core target reader: its pose is the 3D transform,
 * never its `Camera`. Call it where a scope is current: the look-at goes away with that scope.
 */
function createExtension(engine: GwenPluginEngine, createQuery: CreateQuery) {
  const orbitQuery = createQuery([Camera, OrbitBehavior]);
  const pathQuery = createQuery([Camera, CameraPath]);
  const lookAtQuery = createQuery([LookAtTarget]);
  const lookAts = useComponentLookup(LookAtTarget);
  const paths = useComponentLookup(CameraPath);
  // By camera, for this step: the pass moves on to the next waypoint, or ends the path, before the
  // look-at.
  const played = new Map<EntityId, Played>();
  let posed = false;
  const targets = getCameraTargetReader(engine);
  // One pose for the whole pass: `read` overwrites it, nothing is allocated per camera.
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
   * Reads the 3D pose of the entity `index, generation`, target of `cameraId`, into `pose`. Returns
   * true when `pose` holds it; on false the caller keeps the rotation.
   * A destroyed target or a recycled slot (`Gone`), a live entity with no 3D transform
   * (`NoTransform`) and a pooled actor its pool released (`Dormant`) are a loss, told once per
   * camera, source and target in `losses`, the map of the source (look-at or path) that asks: a
   * `camera3d:look-at-lost` payload, plus one `CAMERA:FOLLOW_TARGET_NO_TRANSFORM` log for no
   * transform only. A dormant target gives no log, and the camera turns toward it again once the
   * pool acquires it: the loss record is forgotten when the camera stops reading it. A pose not
   * committed yet (`Pending`) or a status this version does not know is not a loss.
   */
  const read = (
    cameraId: EntityId,
    index: number,
    generation: number,
    losses: Map<EntityId, Loss>,
  ): boolean => {
    const status = targets.read3D(index, generation, pose);
    if (status === CameraTargetStatus.Ok) return true;
    const reason = lostReason(status);
    // Pending, or a status this version does not know: not a loss.
    if (reason === undefined) return false;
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
  const before = (dt: number): void => {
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

    // ── CameraPath — fov of the waypoint ─────────────────────────────────────

    played.clear();
    for (const chunk of pathQuery) {
      const path = chunk.get(CameraPath);
      const cam = chunk.get(Camera);

      for (let row = 0; row < chunk.count; row += 1) {
        const id = chunk.entityId(row);
        const data = getCameraPath(engine, id);
        const waypoint = data?.waypoints[uncheckedAt(path.index, row)];
        if (!data || !waypoint) continue;
        const rotation = [cam.rotX, cam.rotY, cam.rotZ].map((axis) => uncheckedAt(axis, row));
        data.elapsed ||= Number.MIN_VALUE; // a loop that starts again sets it to 0: it moved
        played.set(id, { path: data, elapsed: data.elapsed, waypoint, rotation });
        if (waypoint.fov !== undefined) cam.fov[row] = waypoint.fov;
      }
    }

    // The core keeps the 3D poses from the first target read. Read one now, also for a camera that
    // is not active, so that its first pass finds the pose.
    if (posed) return;
    for (const chunk of lookAtQuery) {
      for (let row = 0; row < chunk.count; row += 1) {
        const { index, generation } = chunk.get(LookAtTarget).entityId;
        if (uncheckedAt(index, row) === NO_TARGET.index) continue;
        const status = targets.read3D(uncheckedAt(index, row), uncheckedAt(generation, row), pose);
        if (status <= CameraTargetStatus.Pending) posed = true;
      }
    }
  };

  /** The waypoint whose `lookAt` turns the camera `id`, undefined when no path turns it. */
  const waypointOf = (id: EntityId): CameraWaypoint | undefined => {
    if (paths.locate(entityIndex(id), entityGeneration(id)) < 0) return undefined;
    const path = getCameraPath(engine, id);
    const last = played.get(id);
    const moved = last !== undefined && last.path.elapsed !== last.elapsed;
    // A path that began after `before`, for one that did not move, is on its first waypoint.
    if (path) return path === last?.path || moved ? last?.waypoint : path.waypoints[0];
    // No data: the path ended in this pass, or a verb stopped it and its time did not move. The end
    // aims, unless something turned the camera since `before`: a `setRotation()` in `onComplete`.
    if (!last || !moved) return undefined;
    const cam = engine.getComponent(id, Camera);
    const now = [cam?.rotX, cam?.rotY, cam?.rotZ];
    return now.every((angle, axis) => angle === last.rotation[axis]) ? last.waypoint : undefined;
  };

  addCameraAdjuster(engine, "@gwenjs/camera3d", (camera) => {
    const id = camera.cameraId;
    const at = lookAts.locate(entityIndex(id), entityGeneration(id));
    if (at >= 0) {
      const { entityId, fixedX, fixedY, fixedZ, syncRotation } = lookAts.columns;
      const index = uncheckedAt(entityId.index, at);
      const generation = uncheckedAt(entityId.generation, at);
      const copies = uncheckedAt(syncRotation, at) === 1; // read now: `read` can detach the columns
      if (index === NO_TARGET.index && generation === NO_TARGET.generation) {
        aim(camera, {
          x: uncheckedAt(fixedX, at),
          y: uncheckedAt(fixedY, at),
          z: uncheckedAt(fixedZ, at),
        });
      } else if (read(id, index, generation, lookAtLosses)) {
        if (copies) {
          // first-person: copy pitch, yaw and roll of the target transform (YXZ, like the view)
          const { x, y, z } = quatToEuler({ x: pose.qx, y: pose.qy, z: pose.qz, w: pose.qw });
          turn(camera, x, y, z);
        } else aim(camera, pose);
      }
    }

    const target = waypointOf(id)?.lookAt;
    if (typeof target === "bigint") {
      const { index, generation } = unpackEntityId(target);
      if (read(id, index, generation, pathLosses)) aim(camera, pose);
    } else if (target !== undefined) aim(camera, target);
  });

  // With camera-core installed first, this runs after its loop on the cameras, where a handler can
  // change the world at once. Installed after, a loss is told at the next step.
  const after = (): void => {
    if (lookAtLosses.size > 0) lookAtLosses.forEach(dropStale);
    if (pathLosses.size > 0) pathLosses.forEach(dropStale);
    frame += 1;
    if (lostEvents.length === 0) return;
    for (const lost of lostEvents.splice(0)) {
      void engine.hooks.callHook("camera3d:look-at-lost", lost);
    }
  };

  return { before, after };
}

/**
 * Registers the extension on `engine.hooks`, for a plugin `setup`. The scoped hooks of the setup
 * engine remove it on `unuse` and on `stop`.
 */
export function installCamera3DExtension(engine: GwenPluginEngine): void {
  // The plugin queries live until `engine:stop` (no public release API).
  const { before, after } = createExtension(engine, (components, key) =>
    engine.createQuery(components, key),
  );
  engine.hooks.hook("engine:before-update", before);
  engine.hooks.hook("engine:after-update", after);
}

/**
 * 3D camera extension system.
 *
 * Moves the cameras with an `OrbitBehavior` before the main `CameraSystem` runs, and turns those with
 * a `LookAtTarget` or a path waypoint `lookAt` inside it, once they have their place.
 */
export const Camera3DExtensionSystem = defineSystem("Camera3DExtensionSystem", () => {
  const engine = useEngine();
  const { before, after } = createExtension(engine, useQuery);
  onBeforeUpdate(before);
  onAfterUpdate(after);
});
