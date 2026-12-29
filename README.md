# @gwenjs/camera3d

3D camera plugin for [GWEN](https://github.com/gwenjs/gwen): orbit, look-at and path cameras on top of `@gwenjs/camera-core`.

## Install

```sh
pnpm add @gwenjs/camera3d
```

The framework packages are peer dependencies: `@gwenjs/core`, `@gwenjs/kit`, `@gwenjs/camera-core`, `@gwenjs/math` and `@gwenjs/schema`.

## Use

Declare the module in `gwen.config.ts`; the build installs `Camera3DPlugin` after the framework camera provider.

```ts
import { defineConfig } from "@gwenjs/app";
import camera3d from "@gwenjs/camera3d/module";

export default defineConfig({
  modules: [camera3d({ layers: { main: { order: 0 } } })],
});
```

Then ask for a camera in a system, an actor or a scene. `use3DCamera` is the normal form in a game; `useCamera` from `@gwenjs/camera-core` is the building block for writing a custom camera plugin.

```ts
const camera = use3DCamera({ viewport: "main", position: { x: 0, y: 2, z: 10 } });
```

Viewports declared in `gwen.config.ts`, or the default `main` when none is declared, exist as soon as the render host is installed, so every plugin setup and every scene, system or actor factory can read them. `viewport:add` is emitted at install, and `set()` on an already registered id is a resize.

## Public API

Entry `@gwenjs/camera3d`:

- `Camera3DPlugin`: the plugin. It requires `camera-core` and the `viewportManager` service and provides `camera3d`.
- `use3DCamera`: composable that returns a `Camera3DHandle`.
- `createCamera3DHandle`: builds a `Camera3DHandle` for an existing camera entity.
- `Camera3DExtensionSystem`: the system that runs orbit, look-at and path cameras. `Camera3DPlugin` runs that frame itself; install the system on its own only without the plugin.
- `LookAtTarget`, `OrbitBehavior`: components read by that system.
- `Camera3DHooks`: the runtime hooks of the plugin. `camera3d:look-at-lost` (`{ cameraId, targetId, reason: "destroyed" | "no-transform" | "dormant" }`) fires once when a look-at camera loses its target; the camera keeps its last rotation.
- Types: `Use3DCameraOpts`, `Camera3DHandle`, `Box`, `Camera3dOptions`, `Camera3dService`. `Box` is one form of the bounds: `bounds` and `setBounds()` also take the sides `minX`, `maxX`, `minY`, `maxY`, `minZ` and `maxZ`, and one left out is open.

Entry `@gwenjs/camera3d/module`: the build-time module (default export) and the type of its options, `Camera3dOptions`.
