# Getting Started

## Installation

```bash
pnpm add @gwenjs/camera3d
```

## Module setup

Register the module in `gwen.config.ts`:

```ts
// gwen.config.ts
import { defineConfig } from '@gwenjs/app'
import camera3d from '@gwenjs/camera3d/module'

export default defineConfig({
  modules: [camera3d()],
})
```

This registers `Camera3DPlugin` (it runs the orbit, look-at and path frame itself) and the `use3DCamera` auto-import.

## Creating your first camera

Call `use3DCamera()` inside a `defineSystem`, `defineActor`, or `defineScene` setup function. The camera entity is created immediately and destroyed automatically when the enclosing context is torn down. `use3DCamera` is the normal form in a game; `useCamera` from `@gwenjs/camera-core` is the building block for writing a custom camera plugin.

Viewports declared in `gwen.config.ts`, or the default `main` when none is declared, exist as soon as the render host is installed, so every plugin setup and every scene, system or actor factory can read them. `viewport:add` is emitted at install, and `set()` on an already registered id is a resize.

```ts
import { use3DCamera } from '@gwenjs/camera3d'

defineSystem('GameCamera', () => {
  const cam = use3DCamera({
    viewport: 'main',
    projection: { type: 'perspective', fov: Math.PI / 3 },
    position: { x: 0, y: 5, z: 10 },
  })

  cam.lookAt({ x: 0, y: 0, z: 0 })
})
```

## Third-person follow

```ts
import { use3DCamera } from '@gwenjs/camera3d'

defineSystem('ThirdPersonCamera', () => {
  const cam = use3DCamera({ viewport: 'main' })

  onUpdate(() => {
    // playerId is an EntityId resolved elsewhere
    // Forward is -Z, so z: 6 is behind the player. The offset turns with the player.
    cam.followThirdPerson(playerId, {
      offset: { x: 0, y: 3, z: 6 },
      lookAt: playerId,
    })
  })
})
```

With no `position`, the camera starts behind the player and faces it, then glides after it. To start elsewhere, give a `position`.

## Using the imperative service

Outside a system setup context, use the `Camera3dService` registered by the plugin:

```ts
const service = engine.inject('camera3d')
const cam = service.getCamera3dHandle({ viewport: 'main' })

if (cam) {
  cam.orbit({
    target: { x: 0, y: 0, z: 0 },
    radius: 20,
    speed: 0.5,
    elevation: Math.PI / 6,
    autoRotate: true,
  })
}
```

`getCamera3dHandle()` returns `null` if the viewport is not registered.

## Camera orientation

A camera at rotation `(0, 0, 0)` looks toward -Z. Rotation is a set of Euler angles in YXZ order (yaw `rotY`, then pitch `rotX`, then roll `rotZ`), and a positive `rotX` pitches the view up.

`lookAt`, `orbit` and a path waypoint `lookAt` set `rotY` and `rotX` so the camera faces its target. With `d` the unit vector from the camera to its target, `rotY = atan2(-d.x, -d.z)` and `rotX = asin(d.y)`. A camera exactly on its target gets `rotX` and `rotY` at 0.

An entity target is read through its 3D transform, never its `Camera`. `firstPerson` copies the pitch, yaw and roll of that transform. A lost target (destroyed, recycled slot, no 3D transform, or a pooled actor its pool released) leaves the rotation as it was.

To react to a lost target, listen to `camera3d:look-at-lost`. It fires once per camera and target, with `reason` `"destroyed"`, `"no-transform"` or `"dormant"` (it fires again when the pool acquires a released actor and releases it again):

```ts
engine.hooks.hook('camera3d:look-at-lost', ({ cameraId, targetId, reason }) => {
  console.warn(`camera ${cameraId} lost ${targetId}: ${reason}`)
})
```

This is the GWEN math convention: `vec3Forward()` is `(0, 0, -1)` and `quatFromEuler` uses the YXZ order (see `docs/api/math.md` in gwenjs/gwen).
