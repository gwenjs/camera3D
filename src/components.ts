// src/components.ts
/**
 * @file 3D-specific ECS components.
 *
 * `LookAtTarget` and `OrbitBehavior` extend the camera pipeline.
 * They are applied by `Camera3DExtensionSystem` (`onBeforeUpdate` phase, `engine:before-update`) which writes
 * the computed euler angles into `Camera.rotX/Y/Z` before `CameraSystem` reads them.
 */

import { defineComponent } from "#gwen/core";
import { Types } from "@gwenjs/schema";

/**
 * The NULL reference of a `Types.entity` field: both lanes at `4294967295`. A `LookAtTarget` whose
 * `entityId` equals it looks at the fixed point instead of an entity. Not part of the public API.
 */
export const NO_TARGET = { index: 4294967295, generation: 4294967295 } as const;

/**
 * Orient a camera to face a target entity or a fixed world point.
 *
 * - When `entityId` is an entity reference (`{ index, generation }`): look at the position of the
 *   entity's 3D transform (read through the camera-core target reader, never its `Camera`) each
 *   frame. Entity 0 (index 0, generation 0) is a valid target.
 * - When `entityId` is the NULL reference (both lanes `4294967295`): look at the fixed point
 *   `(fixedX, fixedY, fixedZ)`.
 * - When `syncRotation === 1`: copy the pitch, yaw and roll (YXZ) of that 3D transform
 *   (first-person mode).
 * - A lost target (destroyed, recycled slot, no 3D transform, or a pooled target its pool
 *   released) keeps the rotation.
 */
export const LookAtTarget = defineComponent({
  name: "LookAtTarget",
  schema: {
    /** Entity reference to track (the NULL reference for a fixed point). */
    entityId: Types.entity,
    /** Fixed X coordinate when entityId is the NULL reference. */
    fixedX: Types.f32,
    /** Fixed Y coordinate when entityId is the NULL reference. */
    fixedY: Types.f32,
    /** Fixed Z coordinate when entityId is the NULL reference. */
    fixedZ: Types.f32,
    /** 1 to copy target rotation (first-person mode), 0 for look-at only. */
    syncRotation: Types.u32,
  },
});

/**
 * Orbit behaviour — camera circles a fixed world point.
 *
 * `Camera3DExtensionSystem` advances `angle` by `speed * dt` each frame when
 * `autoRotate === 1`, then writes the computed position into `Camera.x/y/z`.
 */
export const OrbitBehavior = defineComponent({
  name: "OrbitBehavior",
  schema: {
    /** X coordinate of the orbit center point. */
    targetX: Types.f32,
    /** Y coordinate of the orbit center point. */
    targetY: Types.f32,
    /** Z coordinate of the orbit center point. */
    targetZ: Types.f32,
    /** Distance from the target point. */
    radius: Types.f32,
    /** Rotation speed in radians per second. */
    speed: Types.f32,
    /** Vertical angle in radians (0 = equator, π/2 = top). */
    elevation: Types.f32,
    /** 1 to continuously auto-rotate, 0 to keep current angle. */
    autoRotate: Types.u32,
    /** Current horizontal angle, managed by Camera3DExtensionSystem. */
    angle: Types.f32,
  },
});
