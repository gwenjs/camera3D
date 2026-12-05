import { defineHooks } from "@gwenjs/core";
import type { EntityId } from "@gwenjs/core";

/**
 * The runtime hooks `@gwenjs/camera3d` emits, all in the `camera3d` namespace.
 * `augment.ts` merges them into `GwenRuntimeHooks`.
 */
export const Camera3DHooks = defineHooks({
  /**
   * Fired after the look-at frame when a camera loses the entity it looks at: `"destroyed"` for a
   * destroyed entity or a recycled slot, `"no-transform"` for a live entity with no 3D transform
   * (the frame also logs `CAMERA:FOLLOW_TARGET_NO_TRANSFORM`), `"dormant"` for a pooled actor its
   * pool released (no log: the camera turns toward the slot again after the pool acquires it).
   * Covers `lookAt`, `firstPerson` and a path waypoint `lookAt`. The camera keeps its last
   * rotation. Fired once per camera and target; again after the camera looked at something else
   * and came back, or after the pool acquired the slot and released it again. A camera that holds
   * a `lookAt` and a path waypoint `lookAt` tells each of them.
   */
  "camera3d:look-at-lost": (_event: {
    cameraId: EntityId;
    targetId: EntityId;
    reason: "destroyed" | "no-transform" | "dormant";
  }): void => undefined,
});
