# API Reference

## `use3DCamera(opts?)`

Creates a 3D camera entity bound to a viewport. The entity is automatically destroyed when the enclosing context (system, actor, scene) is torn down. `use3DCamera` is the normal form in a game; `useCamera` from `@gwenjs/camera-core` is the building block for writing a custom camera plugin.

```ts
import { use3DCamera } from '@gwenjs/camera3d'

const cam = use3DCamera({
  viewport: 'main',           // default: 'main'
  priority: 0,                // default: 0
  position: { x: 0, y: 0, z: 0 },
  projection: {
    type: 'perspective',      // 'perspective' | 'orthographic'
    fov: Math.PI / 3,         // perspective only, default: Math.PI/3
    zoom: 1,                  // orthographic only, default: 1
    near: 0.1,                // default: 0.1 (perspective) | -1 (orthographic)
    far: 1000,                // default: 1000 (perspective) | 1 (orthographic)
  },
})
```

**Returns:** `Camera3DHandle`

**Throws:** `CameraViewportNotFoundError` if the viewport is not registered. Viewports declared in `gwen.config.ts`, or the default `main` when none is declared, exist as soon as the render host is installed, so every plugin setup and every scene, system or actor factory can read them. `viewport:add` is emitted at install, and `set()` on an already registered id is a resize.

---

## `Camera3DHandle`

Returned by `use3DCamera()` and `Camera3dService.getCamera3dHandle()`.

### Shared methods

#### `follow(targetId, opts?)`

Follow an entity. Removes any active path.

| Param | Type | Default | Description |
|-------|------|---------|-------------|
| `targetId` | `EntityId` | — | Entity to follow |
| `opts.lerp` | `number` | `0.1` | Smoothing factor 0–1 (1 = instant) |
| `opts.offset` | `Vec3` | `{0,0,0}` | World-space offset |

#### `setPosition(x, y, z)`

Teleport to an absolute world position. Clears follow and path behaviours.

#### `playPath(waypoints, opts?)`

Start a camera path animation.

**Throws:** `CameraEmptyPathError` if `waypoints` is empty.

#### `setBounds(box)`

Constrain camera movement to a world-space box. Pass `null` to remove bounds.

#### `setViewport(viewportId)`

Re-bind the camera to a different registered viewport.

**Throws:** `CameraViewportNotFoundError` if the viewport is not registered.

#### `shake(intensity, opts?)`

Add screen shake trauma. On a perspective camera the view really turns about its own axes, in radians, whatever way the camera faces. On an orthographic camera the view moves and only roll turns. Options are camera-core `ShakeOpts`.

| Param | Type | Default | Description |
|-------|------|---------|-------------|
| `intensity` | `number` | — | Trauma to add, 0 or more. The total is capped at 1. |
| `opts.decay` | `number` | `1` | Trauma lost per second, above 0. With `1`, `shake(0.5)` lasts 0.5 s. |
| `opts.maxAngle` | `number \| { pitch?, yaw?, roll? }` | `0.03` (perspective), `0` (orthographic) | Peak turn in radians, 0 to PI. A number sets pitch, yaw and roll. An object sets each axis; an omitted axis is 0. An orthographic camera applies only roll. |
| `opts.maxOffset` | `number \| { x, y }` | `0` (perspective), `20` (orthographic) | Peak move along the camera right and up axes. Perspective: world units. Orthographic: screen pixels. |

An omitted option keeps the value of the previous `shake`.

**Throws:** `CameraInvalidShakeOptionsError` (`CAMERA:INVALID_SHAKE_OPTIONS`) when `intensity` or an option is out of range, for example `maxAngle: 10` (a value in °). Nothing is stored.

#### `activate()` / `deactivate()`

Enable or disable rendering of this camera.

---

### 3D-specific methods

#### `followThirdPerson(targetId, opts?)`

Third-person follow: camera stays at `offset` behind the target.

| Param | Type | Default | Description |
|-------|------|---------|-------------|
| `targetId` | `EntityId` | — | Entity to follow |
| `opts.offset` | `Vec3` | `{x:0,y:3,z:-6}` | Camera offset from the target |
| `opts.lookAt` | `EntityId \| Vec3` | — | Entity or position to face |
| `opts.lerp` | `number` | `0.08` | Smoothing factor |

#### `firstPerson(targetId, opts?)`

Attach the camera to an entity, copying its rotation.

| Param | Type | Default | Description |
|-------|------|---------|-------------|
| `targetId` | `EntityId` | — | Entity driving the camera |
| `opts.eyeOffset` | `Vec3` | `{x:0,y:1.7,z:0}` | Eye height offset |

#### `orbit(opts)`

Orbit a fixed world point.

| Param | Type | Description |
|-------|------|-------------|
| `opts.target` | `Vec3` | World position to orbit |
| `opts.radius` | `number` | Distance from target |
| `opts.speed` | `number` | Rotation speed (radians/second) |
| `opts.elevation` | `number` | Vertical angle (0 = equator, π/2 = top) |
| `opts.autoRotate` | `boolean` | Continuously rotate (default: `false`) |
| `opts.angle` | `number` | Starting angle in radians. `0` is the +Z side of the target, `π/2` the +X side. Omitted: an orbiting camera keeps its current angle, any other camera starts at `0`. An explicit `0` is honoured |

Calling `orbit()` again without `angle` keeps the angle the camera has reached, it does not reset it to `0`.

#### `getOrbitAngle()`

Returns the current orbit angle in radians, or `undefined` while the camera does not orbit (no `orbit()` call yet, or a later `follow()`, `setPosition()`, ... removed the orbit).

#### `setOrbitAngle(a)`

Sets the orbit angle in radians. The camera moves on the next advance. Every other orbit option is kept, `autoRotate` included.

The angle is not normalised: a negative angle, or one above `2π`, is kept (the position is periodic). It is stored as an f32, so it reads back rounded. On a camera that does not orbit, `setOrbitAngle()` logs a warning and changes nothing.

#### `lookAt(target)`

Orient the camera toward an entity or point each frame.

#### `setRotation(x, y, z)`

Set camera rotation as Euler angles in radians.

#### `setFov(fov)`

Set the perspective field of view in radians.

#### `setZoom(zoom)`

Set the orthographic zoom factor.

---

## `Camera3DPlugin`

```ts
import { Camera3DPlugin } from '@gwenjs/camera3d'

await engine.use(Camera3DPlugin())
```

Runs the orbit, look-at and path frame on `engine:before-update` and registers the `Camera3dService` under `'camera3d'`.

---

## `Camera3dService`

Registered under `'camera3d'` by `Camera3DPlugin`. Use this outside composable contexts.

```ts
const service = engine.inject('camera3d')
const handle = service.getCamera3dHandle(opts?)
```

`getCamera3dHandle(opts?)` accepts the same options as `use3DCamera()` and returns a `Camera3DHandle | null`. Returns `null` (and logs a warning) if the viewport is not found. Unlike `use3DCamera()`, no cleanup is registered — you own the entity lifecycle.

---

## Types

### `Use3DCameraOpts`

```ts
interface Use3DCameraOpts {
  viewport?: string       // default: 'main'
  priority?: number       // default: 0
  position?: Vec3
  projection?: {
    type: 'perspective' | 'orthographic'
    fov?: number          // default: Math.PI/3 (perspective)
    zoom?: number         // default: 1 (orthographic)
    near?: number
    far?: number
  }
}
```

### `Box`

```ts
interface Box {
  x: number; y: number; z: number
  width: number; height: number; depth: number
}
```

### `Camera3dOptions`

```ts
interface Camera3dOptions {
  layers?: {
    main?: { order?: number }
  }
}
```
