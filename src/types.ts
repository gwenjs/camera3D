// src/types.ts
/**
 * @file Public types for @gwenjs/camera3d.
 */

import type { Vec3 } from "@gwenjs/math";
import type { EntityId } from "@gwenjs/schema";
import type {
  BoundsOpts3D,
  CameraClock,
  CameraWaypoint,
  FollowOffsetSpace,
  PathOpts,
  ShakeOpts,
} from "@gwenjs/camera-core";

/** Box bounds in world coordinates. */
export interface Box {
  /** X coordinate of the box origin. */
  x: number;
  /** Y coordinate of the box origin. */
  y: number;
  /** Z coordinate of the box origin. */
  z: number;
  /** Width of the box (X dimension). */
  width: number;
  /** Height of the box (Y dimension). */
  height: number;
  /** Depth of the box (Z dimension). */
  depth: number;
  /**
   * Orthographic cameras only: a perspective camera ignores it, and its place stays in the box.
   * `"view"` (default): all that the camera shows stays inside on x and y. On an axis where the view
   * is not smaller than the box, the camera stays at its middle. `"center"`: the place of the camera
   * only. On z, the place of the camera is always the one that stays inside.
   */
  holds?: "view" | "center";
}

/**
 * The bounds of a camera: a box, or the sides `minX`, `maxX`, `minY`, `maxY`, `minZ` and `maxZ` of
 * camera-core, where a side left out is open. Never both in one object. `holds` goes with both.
 */
export type Bounds =
  | (Box & { [Side in Exclude<keyof BoundsOpts3D, "holds">]?: never })
  | (BoundsOpts3D & Pick<Box, "holds"> & { [Field in Exclude<keyof Box, "holds">]?: never });

/** Options accepted by `use3DCamera()`. */
export interface Use3DCameraOpts {
  /** Viewport id to target. @default 'main' */
  viewport?: string;
  /** Camera priority for conflict resolution. @default 0 */
  priority?: number;
  /**
   * Where the camera starts, the origin included; it then glides to what it follows. Omitted: the
   * camera starts on the first target it follows, and stays at the origin until a follow or a path.
   * Bounds still apply. An axis left out, in JavaScript or a data file, is 0.
   */
  position?: Vec3;
  /**
   * What the camera stays in: a box, or the sides that stop it. A side left out is open.
   * @throws {GwenError} `CAMERA3D:INVALID_BOUNDS` in dev for a side that is not a number, or infinite on the wrong end; no entity is made.
   */
  bounds?: Bounds;
  /** Projection configuration. @default perspective, fov = Math.PI/3, near = 0.1, far = 1000 */
  projection?: {
    /** Projection type: perspective or orthographic. */
    type: "perspective" | "orthographic";
    /** Vertical field of view in radians. Perspective only. @default Math.PI / 3 */
    fov?: number;
    /** Orthographic zoom. @default 1 */
    zoom?: number;
    /** Near clipping plane. @default 0.1 (perspective) or -1 (orthographic) */
    near?: number;
    /** Far clipping plane. @default 1000 (perspective) or 1 (orthographic) */
    far?: number;
  };
  /**
   * `"sim"` (default): orbit, follow, path and shake stop while the game is held (a modal overlay)
   * and slow down with `timeScale`. `"real"`: they keep running on real time (a menu camera).
   * In dev, any other value throws `CAMERA:INVALID_CLOCK` before the camera is made.
   */
  clock?: CameraClock;
}

/**
 * Handle returned by `use3DCamera()`.
 *
 * All methods are safe to call from any lifecycle callback.
 */
export interface Camera3DHandle {
  // ── Shared behaviours (same surface as Camera2DHandle) ────────────────────

  /**
   * Follow the 3D transform of an entity, with a perspective or an orthographic camera. A `Camera`
   * on the target is not read. Removes any active CameraPath, look-at and orbit.
   *
   * @param targetId - Entity to follow. It must be alive and hold a 3D transform.
   * @param opts.lerp   - Share of the distance covered per 1/60 s, 0 to 1. 1 = instant. @default 0.1
   * @param opts.offset - Distance kept from the target, in world units. @default { x:0, y:0, z:0 }
   * @param opts.offsetSpace - `"world"` keeps the offset on the world axes. `"heading"` turns it
   *   with the yaw of the target (forward is -Z, so `z: 6` is 6 units behind it). @default "world"
   * @throws {CameraFollowTargetDeadError} `CAMERA:FOLLOW_TARGET_DEAD` for a destroyed target.
   * @throws {CameraFollowTargetNoTransformError} `CAMERA:FOLLOW_TARGET_NO_TRANSFORM` for a target
   *   with no 3D transform.
   * @throws {CameraFollowTargetDormantError} `CAMERA:FOLLOW_TARGET_DORMANT` for a pooled actor its
   *   pool released (a released target with no 3D transform gets
   *   `CAMERA:FOLLOW_TARGET_NO_TRANSFORM` first).
   * @throws {CameraInvalidFollowOptionsError} `CAMERA:INVALID_FOLLOW_OPTIONS` for an option out of
   *   range, for example a `lerp` above 1. Nothing changes when it throws.
   */
  follow(
    targetId: EntityId,
    opts?: { lerp?: number; offset?: Vec3; offsetSpace?: FollowOffsetSpace },
  ): void;

  /**
   * Move the camera to an absolute world position immediately.
   *
   * Removes any active follow, path, look-at and orbit.
   * @param x - World X coordinate.
   * @param y - World Y coordinate.
   * @param z - World Z coordinate.
   */
  setPosition(x: number, y: number, z: number): void;

  /**
   * Start a travelling path. Removes the follow, the orbit and the path before it. A look-at stays.
   * With no `loop`, the camera stays at the end of the path.
   *
   * @param waypoints - Ordered path waypoints to play.
   * @param opts - Playback options such as looping or completion callbacks.
   * @throws {CameraEmptyPathError} if `waypoints` is empty. Logs `error` before throwing.
   * @throws {GwenPluginNotFoundError} In dev, when `Camera3DPlugin` is not installed and a waypoint has a `lookAt`.
   */
  playPath(waypoints: CameraWaypoint[], opts?: PathOpts): void;

  /**
   * Set or clear the bounds. Each call replaces the whole: a side left out is open, and with no
   * `holds` an orthographic camera holds its view again.
   *
   * @param bounds - A box, or the sides that stop the camera. `null` removes the bounds.
   * @throws {GwenError} `CAMERA3D:INVALID_BOUNDS` in dev for a side that is not a number, or infinite on the wrong end; the bounds stay.
   */
  setBounds(bounds: Bounds | null): void;

  /**
   * Re-bind this camera to a different viewport.
   *
   * @param viewportId - Registered viewport identifier to bind to.
   * @throws {CameraViewportNotFoundError} if `viewportId` is not registered. Logs `error` before throwing.
   */
  setViewport(viewportId: string): void;

  /**
   * Add screen shake trauma. A perspective camera turns about its own axes: a real rotation,
   * whatever way the camera faces. An orthographic camera moves and turns only on roll.
   *
   * @param intensity - Trauma to add, 0 or more. The total is capped at 1.
   * @param opts.decay     - Trauma lost per second, above 0. @default 1 (a full shake lasts 1 s)
   * @param opts.maxAngle  - Peak turn in radians, 0 to PI. A number sets pitch, yaw and roll; an
   *   object sets each one, an omitted axis is 0. An orthographic camera applies only roll.
   *   @default 0.03 on every axis (perspective), 0 (orthographic)
   * @param opts.maxOffset - Peak move along the camera right and up axes. Perspective: world units.
   *   Orthographic: screen pixels. @default 0 (perspective), 20 (orthographic)
   * @throws {CameraInvalidShakeOptionsError} `CAMERA:INVALID_SHAKE_OPTIONS` when `intensity` or an
   *   option is out of range, for example a `maxAngle` in degrees. Nothing is stored.
   */
  shake(intensity: number, opts?: ShakeOpts): void;

  /**
   * Enable rendering of this camera.
   *
   * @throws {CameraNotACameraError} `CAMERA:NOT_A_CAMERA` when the live entity has no `Camera`. A
   *   destroyed one: the call does nothing.
   */
  activate(): void;
  /**
   * Disable rendering of this camera.
   *
   * @throws {CameraNotACameraError} `CAMERA:NOT_A_CAMERA` when the live entity has no `Camera`. A
   *   destroyed one: the call does nothing.
   */
  deactivate(): void;

  // ── 3D-specific behaviours ────────────────────────────────────────────────

  /**
   * Third-person follow: the camera stays at `offset` from the target. By default the offset is in
   * the heading space of the target, so the camera stays behind it and turns with it. Optionally
   * looks at an entity or point. Throws like `follow`.
   *
   * @param targetId - Entity to follow from a third-person offset.
   * @param opts.offset  - Camera offset from the target. In the heading space (the default),
   *   forward is -Z, so `z: 6` is behind it.
   *   @default { x:0, y:3, z:6 }
   * @param opts.offsetSpace - `"heading"` turns the offset with the target. `"world"` keeps it
   *   on the world axes. @default "heading"
   * @param opts.lookAt  - Entity id or world position to orient toward.
   * @param opts.lerp    - Share of the distance covered per 1/60 s, 0 to 1. @default 0.08
   * @throws {GwenPluginNotFoundError} In dev, when `Camera3DPlugin` is not installed and `lookAt` is given.
   */
  followThirdPerson(
    targetId: EntityId,
    opts?: {
      offset?: Vec3;
      offsetSpace?: FollowOffsetSpace;
      lookAt?: EntityId | Vec3;
      lerp?: number;
    },
  ): void;

  /**
   * First-person: camera is attached to `targetId` at `eyeOffset`, copying the pitch, yaw and
   * roll of its 3D transform (never its `Camera`) every frame. Throws like `follow`. A target lost
   * later (destroyed, recycled slot, no 3D transform, or a pooled target its pool released) keeps
   * the last rotation and fires `camera3d:look-at-lost` once, like `lookAt`.
   *
   * @param targetId - Entity whose transform drives the camera.
   * @param opts.eyeOffset - Eye position in the heading space of the target (it turns with the
   *   target yaw). @default { x:0, y:1.7, z:0 }
   * @throws {GwenPluginNotFoundError} In dev, when `Camera3DPlugin` is not installed.
   */
  firstPerson(targetId: EntityId, opts?: { eyeOffset?: Vec3 }): void;

  /**
   * Orbit a fixed world point, optionally auto-rotating.
   *
   * @param opts.target     - World position to orbit around.
   * @param opts.radius     - Distance from the target.
   * @param opts.speed      - Rotation speed in radians/second.
   * @param opts.elevation  - Vertical angle in radians (0 = equator, Math.PI/2 = top).
   * @param opts.autoRotate - Continuously rotate. @default false
   * @param opts.angle      - Starting angle in radians. Angle 0 is on the +Z side of the target and
   *   `Math.PI / 2` on the +X side. Omitted: an already orbiting camera keeps its current angle,
   *   any other camera starts at 0. An explicit 0 is honoured. The angle is not normalised (stored as an f32,
   *   so it reads back rounded).
   * @throws {GwenPluginNotFoundError} In dev, when `Camera3DPlugin` is not installed.
   */
  orbit(opts: {
    target: Vec3;
    radius: number;
    speed: number;
    elevation: number;
    autoRotate?: boolean;
    angle?: number;
  }): void;

  /**
   * Read the current orbit angle.
   *
   * @returns The angle in radians, or `undefined` when the camera does not orbit.
   */
  getOrbitAngle(): number | undefined;

  /**
   * Set the orbit angle, for instance to follow a mouse drag. The position follows on the next
   * advance. Every other orbit field is kept, `autoRotate` included.
   *
   * The angle is not normalised: a negative value or one above `2 * Math.PI` is kept (the
   * position is periodic). It is stored as an f32, so it reads back rounded.
   * On a camera that does not orbit, logs a warning and changes nothing.
   *
   * @param angle - New angle in radians.
   */
  setOrbitAngle(angle: number): void;

  /**
   * Look at an entity or world position each frame.
   *
   * An entity is read through its 3D transform, never its `Camera`: any actor with a transform
   * works, even one spawned in the same frame. When the entity is lost (destroyed, recycled slot,
   * no 3D transform, or a pooled target its pool released) the camera keeps its last rotation;
   * nothing is thrown. The hook `camera3d:look-at-lost` fires once per camera and target, again if
   * the camera looks away and back, or after the pool acquired a released target and released it
   * again. No 3D transform also logs `CAMERA:FOLLOW_TARGET_NO_TRANSFORM` once.
   *
   * Adds `LookAtTarget` component.
   * @param target - Entity id or world-space position to face.
   * @throws {GwenPluginNotFoundError} In dev, when `Camera3DPlugin` is not installed.
   */
  lookAt(target: EntityId | Vec3): void;

  /**
   * Set camera rotation in Euler radians.
   *
   * @param x - Rotation around the X axis.
   * @param y - Rotation around the Y axis.
   * @param z - Rotation around the Z axis.
   * @throws {CameraNotACameraError} `CAMERA:NOT_A_CAMERA` when the live entity has no `Camera`. A
   *   destroyed one: the call does nothing.
   */
  setRotation(x: number, y: number, z: number): void;

  /**
   * Set the vertical field of view in radians.
   *
   * @param fov - Perspective field of view value.
   * @throws {CameraNotACameraError} `CAMERA:NOT_A_CAMERA` when the live entity has no `Camera`. A
   *   destroyed one: the call does nothing.
   */
  setFov(fov: number): void;

  /**
   * Set orthographic zoom.
   *
   * @param zoom - Orthographic zoom factor.
   * @throws {CameraNotACameraError} `CAMERA:NOT_A_CAMERA` when the live entity has no `Camera`. A
   *   destroyed one: the call does nothing.
   */
  setZoom(zoom: number): void;
}

/**
 * Plugin configuration for @gwenjs/camera3d.
 *
 * Passed to the module configuration in gwen.config.ts.
 */
export interface Camera3dOptions {
  /** Layer configuration with render order. */
  layers?: {
    /** Main layer configuration. */
    main?: {
      /** Render order for the main camera layer. */
      order?: number;
    };
  };
}

/**
 * Service provided by Camera3D plugin under `'camera3d'`.
 *
 * Provides methods to create and manage 3D cameras at runtime.
 */
export interface Camera3dService {
  /**
   * Create a new 3D camera handle.
   *
   * The camera belongs to the scope current at the call (scene factory, `onEnter`, actor, system)
   * and is destroyed with it, like `use3DCamera`. Called outside any scope, it lives until the
   * engine stops.
   *
   * @param opts - Configuration options for the camera.
   * @returns The camera handle, or null if creation failed.
   * @throws {CameraInvalidClockError} In dev, when `opts.clock` is not `"sim"` or `"real"`.
   * @throws {GwenError} `CAMERA3D:INVALID_BOUNDS` in dev, when a side of `opts.bounds` is no place for a camera.
   */
  getCamera3dHandle(opts?: Use3DCameraOpts): Camera3DHandle | null;
}

// Augment the typed service registry so engine.inject('camera3d') is fully typed.
declare module "@gwenjs/schema" {
  interface GwenProvides {
    camera3d: Camera3dService;
  }
}
