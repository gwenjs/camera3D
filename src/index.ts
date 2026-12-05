/**
 * @file Public API for `@gwenjs/camera3d`.
 *
 * Exports the composable `use3DCamera()`, plugin, and types for 3D camera control.
 *
 * @example
 * ```ts
 * import { use3DCamera, Camera3DPlugin } from '@gwenjs/camera3d'
 * ```
 */

import "./augment.js";

export { use3DCamera } from "./use-3d-camera.js";
export { createCamera3DHandle } from "./camera3d-handle.js";
export { Camera3DPlugin } from "./plugin.js";
export { Camera3DExtensionSystem } from "./camera3d-extension-system.js";
export { LookAtTarget, OrbitBehavior } from "./components.js";
export { Camera3DHooks } from "./hooks.js";

export type {
  Use3DCameraOpts,
  Camera3DHandle,
  Box,
  Camera3dOptions,
  Camera3dService,
} from "./types.js";
