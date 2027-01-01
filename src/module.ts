/**
 * Build-time GWEN module for @gwenjs/camera3d.
 *
 * Add to gwen.config.ts:
 *   import camera3d from '@gwenjs/camera3d/module'
 *   modules: [camera3d({ layers: { main: { order: 0 } } })]
 *
 * IMPORTANT: Never import from './index.js' here — always import from './plugin.js'.
 */

import { defineGwenModule } from "@gwenjs/kit/module";
import type { Camera3dOptions } from "./types.js";

export type { Camera3dOptions } from "./types.js";

/** The key `clock` of the options themselves asks for the real clock. */
const REAL = { option: "clock", value: "real", topLevel: true, what: 'clock: "real"' } as const;

export default defineGwenModule<Camera3dOptions>({
  meta: {
    name: "@gwenjs/camera3d",
    configKey: "camera3d",
  },
  defaults: {
    layers: { main: { order: 0 } },
  },
  // `cameraRealClock` belongs to the camera-core module (its flag). This module only adds the
  // calls of this package that put a camera, or one shake, on real time. `getCamera3dHandle` and
  // `shake` are methods: the build reads their name, whatever the object.
  features: [
    {
      name: "cameraRealClock",
      uses: [
        { call: "use3DCamera", from: "@gwenjs/camera3d", ...REAL },
        { method: "getCamera3dHandle", argument: 0, ...REAL },
        { method: "shake", argument: 1, ...REAL },
      ],
    },
  ],
  async setup(options, kit) {
    kit.addPlugin({
      src: "@gwenjs/camera3d",
      export: "Camera3DPlugin",
      name: "@gwenjs/camera3d",
      requires: { plugins: ["camera-core"], services: ["viewportManager"] },
      provides: ["camera3d"],
      options,
    });

    kit.addAutoImports([{ name: "use3DCamera", from: "@gwenjs/camera3d" }]);
  },
});
