/**
 * Declaration merging: types the hooks of `@gwenjs/camera3d`.
 * Loaded as a side effect of the `.` entry.
 */

import type { InferHooks } from "@gwenjs/schema";
import type { Camera3DHooks } from "./hooks.js";

declare module "@gwenjs/schema" {
  interface GwenRuntimeHooks extends InferHooks<typeof Camera3DHooks> {}
}
