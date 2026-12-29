/**
 * @file Camera3D plugin factory.
 *
 * Runs the camera3d extension frame (orbit, look-at and path transformations)
 * and registers the Camera3dService under 'camera3d'.
 */

import type { GwenPluginEngine } from "@gwenjs/schema";
import { getCurrentScope } from "@gwenjs/kit";
import { definePlugin } from "@gwenjs/kit/plugin";
import {
  Camera,
  CameraBounds,
  CameraErrorCodes,
  CameraViewportNotFoundError,
  setCameraViewport,
} from "@gwenjs/camera-core";
import { cameraBoundsOf } from "./bounds.js";
import { applyClockOption, assertClockOption } from "./clock.js";
import { installCamera3DExtension } from "./camera3d-extension-system.js";
import { createCamera3DHandle } from "./camera3d-handle.js";
import type { Camera3dOptions, Camera3dService, Use3DCameraOpts, Camera3DHandle } from "./types.js";

const DEFAULTS: Camera3dOptions = { layers: { main: { order: 0 } } };

/**
 * GWEN plugin that enables 3D camera functionality.
 *
 * Requires the `camera-core` plugin (it rejects with a `GwenPluginDependencyError`
 * otherwise). The camera manager and the viewport manager come from the render
 * host, not from this plugin. It registers the extension frame on `engine:before-update`, the first aim
 * of a camera with no place on `engine:update`, and the `Camera3dService` under `'camera3d'`.
 *
 * @example
 * ```ts
 * import { CameraCorePlugin } from "@gwenjs/camera-core"
 * import { RenderHostPlugin } from "@gwenjs/renderer-core"
 * import { Camera3DPlugin } from "@gwenjs/camera3d"
 *
 * await engine.use(RenderHostPlugin())
 * await engine.use(CameraCorePlugin())
 * await engine.use(Camera3DPlugin())
 * ```
 */
export const Camera3DPlugin = definePlugin(
  { provides: ["camera3d"], options: { defaults: DEFAULTS } },
  () => ({
    name: "@gwenjs/camera3d",
    requires: { plugins: ["camera-core"], services: ["viewportManager"] },
    async setup(engine: GwenPluginEngine) {
      installCamera3DExtension(engine);

      const log = engine.inject("logger").child("camera3d:service");

      const service: Camera3dService = {
        getCamera3dHandle(opts: Use3DCameraOpts = {}): Camera3DHandle | null {
          const viewportId = opts.viewport ?? "main";
          const viewports = engine.inject("viewportManager");

          if (!viewports.get(viewportId)) {
            const err = new CameraViewportNotFoundError(viewportId);
            log.warn(`[${CameraErrorCodes.VIEWPORT_NOT_FOUND}] ${err.message} — ${err.hint}`);
            return null;
          }

          const proj = opts.projection;
          const isPerspective = proj?.type !== "orthographic";
          if (typeof __GWEN_DEV__ !== "undefined" ? __GWEN_DEV__ : true)
            assertClockOption(opts.clock, "getCamera3dHandle");
          const bounds = opts.bounds && cameraBoundsOf(opts.bounds, "getCamera3dHandle");

          // The camera belongs to the scope current at the call. Its cleanup is registered before
          // anything is written. Outside any scope, the camera lives until the engine stops.
          const owner = getCurrentScope();
          const id = engine.createEntity();
          owner?.onCleanup(() => {
            engine.destroyEntity(id);
          });

          engine.addComponent(id, Camera, {
            active: 1,
            priority: opts.priority ?? 0,
            projectionType: isPerspective ? 1 : 0,
            zoom: proj?.zoom ?? 1,
            fov: proj?.fov ?? Math.PI / 3,
            near: proj?.near ?? (isPerspective ? 0.1 : -1),
            far: proj?.far ?? (isPerspective ? 1000 : 1),
            x: opts.position?.x ?? 0,
            y: opts.position?.y ?? 0,
            z: opts.position?.z ?? 0,
            noPlace: opts.position ? 0 : 1, // 1: camera-core puts it on the first pose it follows
            rotX: 0,
            rotY: 0,
            rotZ: 0,
          });

          setCameraViewport(engine, id, viewportId);
          applyClockOption(engine, id, opts.clock);
          if (bounds) engine.addComponent(id, CameraBounds, bounds);

          return createCamera3DHandle(id, engine, log);
        },
      };

      engine.provide("camera3d", service);
    },
  }),
);
