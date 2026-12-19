/**
 * @file The `clock` option of the 3D camera entry points.
 *
 * camera-core stores the clock (`setCameraClock`) and lists the cameras on real time
 * (`getRealClockCameras`). This file checks the value before a camera is made, and gives an
 * omitted `clock` the clock of the scope that makes the camera, as camera-core does.
 */

import { featureDisabled, getCurrentScope } from "@gwenjs/kit";
import { CameraInvalidClockError, setCameraClock, type CameraClock } from "@gwenjs/camera-core";
import type { GwenEngine } from "#gwen/core";
import type { EntityId } from "@gwenjs/schema";

/**
 * Dev only: a `clock` that is not `"sim"`, `"real"` or omitted, or `"real"` in a build without the
 * real clock, throws before any entity exists, so a refused call leaves no camera behind.
 *
 * @throws {CameraInvalidClockError} `CAMERA:INVALID_CLOCK`.
 * @throws {GwenError} `CAMERA:FEATURE_DISABLED`.
 */
export function assertClockOption(clock: unknown, composable: string): void {
  if (clock !== undefined && clock !== "sim" && clock !== "real") {
    throw new CameraInvalidClockError(clock, composable);
  }
  if (clock === "real" && !realClockOn()) {
    throw featureDisabled("CAMERA", "cameraRealClock", 'clock: "real"');
  }
}

/** The build has the real camera clock (`cameraRealClock`, a camera-core feature). Unset: on. */
function realClockOn(): boolean {
  return typeof __GWEN_CAMERA_REAL_CLOCK__ !== "undefined" ? __GWEN_CAMERA_REAL_CLOCK__ : true;
}

/**
 * Stores the clock of a new camera: `clock`, or `"real"` when it is omitted inside a scope on real
 * time (a modal overlay and what it makes). Otherwise the camera stays on `"sim"`. With the build
 * feature `cameraRealClock` off, an omitted `clock` stores nothing.
 */
export function applyClockOption(
  engine: GwenEngine,
  id: EntityId,
  clock: CameraClock | undefined,
): void {
  if (clock !== undefined) {
    setCameraClock(engine, id, clock);
    return;
  }
  if (realClockOn() && getCurrentScope()?.realTime === true) setCameraClock(engine, id, "real");
}
