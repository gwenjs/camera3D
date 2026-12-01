/**
 * Build-time GWEN module for @gwenjs/camera3d.
 *
 * Add to gwen.config.ts:
 *   modules: [['@gwenjs/camera3d', { layers: { main: { order: 0 } } }]]
 *
 * IMPORTANT: Never import from './index.js' here — always import from './plugin.js'.
 */

import { defineGwenModule } from "@gwenjs/kit/module";
import type { Camera3dOptions } from "./types.js";

export default defineGwenModule<Camera3dOptions>({
  meta: {
    name: "@gwenjs/camera3d",
    configKey: "camera3d",
  },
  defaults: {
    layers: { main: { order: 0 } },
  },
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
