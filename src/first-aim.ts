/**
 * @file The aim of a camera with no place (`Camera.noPlace` 1). camera-core moves it to its follow
 * after the look-at is computed, so the look-at of its first picture aims from the place it will take.
 *
 * It runs on `engine:update`, where the pose of a target spawned in the last step can be read, and
 * in the verbs of the handle, for a call made later in the update.
 */

import {
  Camera,
  CameraBounds,
  CameraTargetStatus,
  FollowTarget,
  getCameraTargetReader,
} from "@gwenjs/camera-core";
import { quatToEuler } from "@gwenjs/math";
import type { Vec3 } from "@gwenjs/math";
import type { EntityId, GwenPluginEngine, TransformSample3D } from "@gwenjs/schema";
import { LookAtTarget, NO_TARGET } from "./components.js";
import type { CreateQuery } from "./camera3d-extension-system.js";

/** The pitch and yaw that look from the first point to the second. */
function aim(from: Vec3, to: Vec3): { rotX: number; rotY: number } {
  const x = to.x - from.x;
  const y = to.y - from.y;
  const z = to.z - from.z;
  const length = Math.sqrt(x * x + y * y + z * z);
  if (length === 0) return { rotX: 0, rotY: 0 };
  return { rotX: Math.asin(y / length), rotY: Math.atan2(-x / length, -z / length) };
}

/** The 3D pose of the entity `ref`, undefined when it has none to read. */
function poseOf(
  engine: GwenPluginEngine,
  ref: { index: number; generation: number },
): TransformSample3D | undefined {
  const pose = { x: 0, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1, scaleX: 1, scaleY: 1, scaleZ: 1 };
  const status = getCameraTargetReader(engine).read3D(ref.index, ref.generation, pose);
  return status === CameraTargetStatus.Ok ? pose : undefined;
}

/**
 * The place where camera-core puts the camera `id` at its next step: the 3D pose that it follows,
 * plus the offset, inside the bounds. Undefined when there is no pose to read.
 */
function firstPlace(engine: GwenPluginEngine, id: EntityId): Vec3 | undefined {
  const follow = engine.getComponent(id, FollowTarget);
  if (!follow) return undefined;
  // Every follow of this package reads the 3D transform, whatever the projection.
  const pose = poseOf(engine, follow.entityId);
  if (!pose) return undefined;
  // The heading, as `headingOffset3D` of camera-core (`follow-heading.ts`, not exported): a target that faces straight up or down has none.
  const side = 2 * (pose.qx * pose.qz + pose.qw * pose.qy);
  const ahead = 1 - 2 * (pose.qx * pose.qx + pose.qy * pose.qy);
  const length = Math.sqrt(side * side + ahead * ahead);
  const turned = follow.offsetSpace === 1 && length >= 1e-6;
  const sin = turned ? side / length : 0;
  const cos = turned ? ahead / length : 1;
  const x = pose.x + follow.offsetX * cos + follow.offsetZ * sin;
  const y = pose.y + follow.offsetY;
  const z = pose.z - follow.offsetX * sin + follow.offsetZ * cos;
  const box = engine.getComponent(id, CameraBounds);
  if (!box) return { x, y, z };
  return {
    x: Math.max(box.minX, Math.min(box.maxX, x)),
    y: Math.max(box.minY, Math.min(box.maxY, y)),
    z: Math.max(box.minZ, Math.min(box.maxZ, z)),
  };
}

/** The rotation that a camera with no place takes with its place, undefined for any other. */
function firstTurn(engine: GwenPluginEngine, id: EntityId) {
  const cam = engine.getComponent(id, Camera);
  const lookAt = engine.getComponent(id, LookAtTarget);
  if (cam?.noPlace !== 1 || !lookAt) return undefined;
  const place = firstPlace(engine, id);
  if (!place) return undefined;
  const { index, generation } = lookAt.entityId;
  if (index === NO_TARGET.index && generation === NO_TARGET.generation) {
    const point = { x: lookAt.fixedX, y: lookAt.fixedY, z: lookAt.fixedZ };
    return { ...aim(place, point), rotZ: cam.rotZ };
  }
  const pose = poseOf(engine, lookAt.entityId);
  if (!pose) return undefined;
  if (lookAt.syncRotation !== 1) return { ...aim(place, pose), rotZ: cam.rotZ };
  const turn = quatToEuler({ x: pose.qx, y: pose.qy, z: pose.qz, w: pose.qw });
  return { rotX: turn.x, rotY: turn.y, rotZ: turn.z };
}

/** Turns the camera `id` toward its look-at now, when it has no place. */
export function aimFirst(engine: GwenPluginEngine, id: EntityId): void {
  const cam = engine.getComponent(id, Camera);
  const turn = firstTurn(engine, id);
  if (cam && turn) engine.addComponent(id, Camera, { ...cam, ...turn });
}

/** The frame that turns every live camera with no place toward its look-at. */
export function createFirstAimFrame(
  engine: GwenPluginEngine,
  createQuery: CreateQuery,
): () => void {
  const query = createQuery([Camera, LookAtTarget, FollowTarget]);
  return () => {
    for (const chunk of query) {
      for (let row = 0; row < chunk.count; row += 1) {
        // `firstTurn` allocates: a camera that has its place, or that is not live, stops here.
        const { noPlace, active } = chunk.get(Camera);
        if (noPlace[row] !== 1 || active[row] !== 1) continue;
        const turn = firstTurn(engine, chunk.entityId(row));
        if (!turn) continue;
        const cam = chunk.get(Camera);
        cam.rotX[row] = turn.rotX;
        cam.rotY[row] = turn.rotY;
        cam.rotZ[row] = turn.rotZ;
      }
    }
  };
}
