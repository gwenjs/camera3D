# API Reference

## `use3DCamera(opts?)`

Creates a 3D camera entity bound to a viewport. The entity is automatically destroyed when the enclosing context (system, actor, scene) is torn down. `use3DCamera` is the normal form in a game; `useCamera` from `@gwenjs/camera-core` is the building block for writing a custom camera plugin.

```ts
import { use3DCamera } from '@gwenjs/camera3d'

const cam = use3DCamera({
  viewport: 'main',           // default: 'main'
  priority: 0,                // default: 0
  position: { x: 0, y: 5, z: 10 }, // default: none, see below
  projection: {
    type: 'perspective',      // 'perspective' | 'orthographic'
    fov: Math.PI / 3,         // perspective only, default: Math.PI/3
    zoom: 1,                  // orthographic only, default: 1
    near: 0.1,                // default: 0.1 (perspective) | -1 (orthographic)
    far: 1000,                // default: 1000 (perspective) | 1 (orthographic)
  },
  bounds: { minY: 0 },        // default: none, see setBounds()
})
```

### Where the camera starts

- With a `position`, the origin included, the camera starts there, then glides to what it follows. An axis left out is 0: TypeScript asks for the three, so this is for JavaScript and data files.
- With no `position`, it starts on the first target it follows, `offset` and bounds included, then glides. A target spawned during an update is followed from the next step. A `lookAt` aims from the place of each picture, the first one included. A `lookAt` target spawned during an update is faced from the next step.
- With no `position`, nothing to follow and no path, it stays at the origin.

In each case, the [bounds](#setbounds-bounds) apply from the first picture: the place of a perspective camera, or what an orthographic one shows, stays inside them.

`setPosition()` also gives the camera a place, and so does `playPath()` or `orbit()` once a step has run: a later follow glides from it.

**Returns:** `Camera3DHandle`

**Throws:** `CameraViewportNotFoundError` if the viewport is not registered. Viewports declared in `gwen.config.ts`, or the default `main` when none is declared, exist as soon as the render host is installed, so every plugin setup and every scene, system or actor factory can read them. `viewport:add` is emitted at install, and `set()` on an already registered id is a resize.

**Throws:** `GwenPluginNotFoundError` (`CORE:PLUGIN_NOT_FOUND`) in dev when camera-core is not installed: nothing would draw the camera. In a scene, or on a running engine, the call throws before any entity exists. In the setup of a plugin or a system before the start, camera-core can still come: `engine.start()` rejects if it did not. The fix is `modules: [camera3d()]` in `gwen.config.ts`. With no config file, await `engine.use(CameraCorePlugin())` before the first scene: a scene that installs it itself with `useSystem()` makes its camera in `onEnter`, not in its factory. `Camera3DPlugin` itself is not needed to draw the camera, but [some calls need it](#without-the-plugin).

---

## `Camera3DHandle`

Returned by `use3DCamera()` and `Camera3dService.getCamera3dHandle()`.

A handle outlives the `Camera` of its entity:

| Call | The entity is alive and has no `Camera` | The entity is destroyed |
|---|---|---|
| `activate`, `deactivate`, `setRotation`, `setFov`, `setZoom` | throws [`CAMERA:NOT_A_CAMERA`](https://gwenjs.github.io/gwen/api/errors#camera-not-a-camera), and writes nothing | does nothing: a cleanup can call `deactivate()` |
| `setPosition`, `follow`, `followThirdPerson`, `firstPerson`, `orbit`, `playPath`, `shake` | throws the same error | throws the same error |

While a query loop is open, the engine [holds back the adds, the removals and the destroys](https://gwenjs.github.io/gwen/api/camera-core#verbs-in-a-query-loop). The calls of this table count them: a camera made there is accepted, a camera removed there throws `CAMERA:NOT_A_CAMERA`, and two shakes add up. `setOrbitAngle()` and `getOrbitAngle()` see an orbit started there. The target of a follow is the exception: one made there throws `CAMERA:FOLLOW_TARGET_DEAD`, one destroyed there is still accepted.

### Shared methods

#### `follow(targetId, opts?)`

Follow the 3D transform of an entity, with a perspective or an orthographic camera. A `Camera` on the target is not read. Removes any active path, look-at and orbit. A camera that has [no place yet](#where-the-camera-starts) starts on the target.

| Param | Type | Default | Description |
|-------|------|---------|-------------|
| `targetId` | `EntityId` | — | Entity to follow. It must be alive and hold a 3D transform. |
| `opts.lerp` | `number` | `0.1` | Share of the distance covered per 1/60 s, 0 to 1 (1 = instant). It is time based: the same speed at any frame rate. The first jump of a camera with no `position` does not use it. |
| `opts.offset` | `Vec3` | `{0,0,0}` | Distance kept from the target, in world units |
| `opts.offsetSpace` | `"world" \| "heading"` | `"world"` | `"world"` keeps the offset on the world axes. `"heading"` turns it with the yaw of the target. Forward is -Z, so `z: 6` is 6 units behind it. |

**Throws** (nothing changes when it throws: the previous follow, look-at and orbit stay):

- `CameraFollowTargetDeadError` (`CAMERA:FOLLOW_TARGET_DEAD`): the target is destroyed.
- `CameraFollowTargetNoTransformError` (`CAMERA:FOLLOW_TARGET_NO_TRANSFORM`): the target has no 3D transform.
- `CameraFollowTargetDormantError` (`CAMERA:FOLLOW_TARGET_DORMANT`): the target is a pooled actor its pool released. A released target with no 3D transform gets `CAMERA:FOLLOW_TARGET_NO_TRANSFORM` first. The pool releases at the end of the frame, so a follow asked in the frame of the `release()` is accepted and the next frame fires `camera:follow-lost` with reason `dormant`.
- `CameraInvalidFollowOptionsError` (`CAMERA:INVALID_FOLLOW_OPTIONS`): an option is out of range, for example `lerp` above 1.

#### `setPosition(x, y, z)`

Teleport to an absolute world position. Removes any active follow, path, look-at and orbit.

#### `playPath(waypoints, opts?)`

Start a camera path: the camera goes to one waypoint at a time, over its `duration` in seconds. `0` is a cut. Removes any active follow, orbit and path. A `lookAt()` stays. With no `loop`, the camera stays at the end of the path.

| Field | What the path does |
|---|---|
| `position` | Moves the camera, from the waypoint before or from its place. |
| `lookAt` | Aims at a point or an entity from the first step of the segment, with no transition. |
| `rotation` | Turns the camera, each axis by the short way. Any look-at wins over it. |
| `fov`, `zoom` | Goes to this value: `fov` in radians for a perspective camera, `zoom` for an orthographic one. |
| `easing` | Curves the move, the turn and the `fov` or `zoom`. Default `linear`. |

A field left out does not change the camera. `onWaypoint(index)` runs for each waypoint reached, the last one too, then `onComplete` if the path does not loop. They run once the cameras of the step are placed: what they change is seen at the next step, all together. A path started in `onComplete` plays.

In a pause (`timeScale` 0, or a held simulation), a path under way keeps the last aim of the camera, even if the target of its `lookAt` moves. A path that starts in the pause aims once, then keeps that aim. A `setRotation()` made in the pause is shown. The next step that has time aims at the `lookAt` again. With `clock: "real"`, the path goes on. More in [camera paths](https://gwenjs.github.io/gwen/api/camera-core#camera-paths).

A path called in the same step as `orbit()` or `setOrbitAngle()` starts from the place that the camera had before that call: they move it at the next step.

To go back to an orbit after the path, call `orbit()` in `onComplete`. The return is a cut. Read the angle while the camera orbits:

```ts
const statue = { target: { x: 0, y: 1, z: 0 }, radius: 8, speed: 0.3, elevation: 0.4, autoRotate: true }
const angle = camera.getOrbitAngle() // undefined once the path started
camera.playPath(waypoints, { onComplete: () => camera.orbit({ ...statue, angle }) })
```

**Throws:** `CameraEmptyPathError` if `waypoints` is empty. Nothing changes then: the previous follow, orbit and path stay.

#### `setBounds(bounds)`

Keep the camera in the world: give a box, or the sides that stop it. `null` removes the bounds. The `bounds` option of `use3DCamera` takes the same box or sides.

The sides are `minX`, `maxX`, `minY`, `maxY`, `minZ` and `maxZ`, the `BoundsOpts3D` of `@gwenjs/camera-core`. A side left out is open: `{ minY: 0 }` is a floor with no ceiling. Write a box or sides, not both: TypeScript refuses the two in one object.

- A perspective camera: its place stays inside, on x, y and z. `holds` has no effect on it.
- An orthographic camera: all that it shows stays inside on x and y (`holds: 'view'`, the default). Between two closed sides that are not farther apart than the view, the camera stays at their middle. With `holds: 'center'`, only its place is held, so the edges of the picture can show the outside. On z, its place is held in both cases.

```ts
camera.setBounds({ x: 0, y: 0, z: -10, width: 4000, height: 2000, depth: 20 }) // the view
camera.setBounds({ x: 0, y: 0, z: -10, width: 4000, height: 2000, depth: 20, holds: 'center' })
camera.setBounds({ minX: 0, maxX: 4000, minY: 0 }) // a floor, two walls, no ceiling
```

Each call replaces the whole: a side left out is open again, and with no `holds` the view is held again. When the size of the view is not known (no `ScreenPlugin`, a container of size 0), the place is held and camera-core warns once in dev, `CAMERA:BOUNDS_NO_VIEW_SIZE`. The size of the view is the one of a camera that is not turned.

**Throws:** [`CAMERA3D:INVALID_BOUNDS`](./errors.md#camera3d-invalid-bounds) in dev for a side that is not a number, or infinite on the wrong end. The bounds from before stay.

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

Third-person follow: the camera stays at `offset` from the target. By default the offset is in the heading space of the target (forward is -Z, so `z: 6` is behind it), so the camera stays behind the target and turns with it. Throws like `follow`.

| Param | Type | Default | Description |
|-------|------|---------|-------------|
| `targetId` | `EntityId` | — | Entity to follow |
| `opts.offset` | `Vec3` | `{x:0,y:3,z:6}` | Camera offset from the target |
| `opts.offsetSpace` | `"world" \| "heading"` | `"heading"` | `"heading"` turns the offset with the target. `"world"` keeps it on the world axes. |
| `opts.lookAt` | `EntityId \| Vec3` | — | Entity or position to face |
| `opts.lerp` | `number` | `0.08` | Share of the distance covered per 1/60 s, 0 to 1. The first jump of a camera with no `position` does not use it. |

#### `firstPerson(targetId, opts?)`

Attach the camera to an entity, copying the pitch, yaw and roll of its 3D transform (never its `Camera`) every frame. Throws like `follow`. If the target is lost later (including a pooled target its pool released), the camera keeps its last rotation and [`camera3d:look-at-lost`](#camera3d-look-at-lost) fires once.

| Param | Type | Default | Description |
|-------|------|---------|-------------|
| `targetId` | `EntityId` | — | Entity driving the camera |
| `opts.eyeOffset` | `Vec3` | `{x:0,y:1.7,z:0}` | Eye position from the target. It turns with the yaw of the target. |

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

Returns the current orbit angle in radians, or `undefined` while the camera does not orbit (no `orbit()` call yet, or a later `follow()`, `setPosition()`, `playPath()`, ... removed the orbit).

#### `setOrbitAngle(a)`

Sets the orbit angle in radians. The camera moves on the next advance. Every other orbit option is kept, `autoRotate` included.

The angle is not normalised: a negative angle, or one above `2π`, is kept (the position is periodic). It is stored as an f32, so it reads back rounded. On a camera that does not orbit, `setOrbitAngle()` logs a warning and changes nothing.

#### `lookAt(target)`

Orient the camera toward an entity or point each frame.

An entity is read through its 3D transform, never its `Camera`: any actor with a transform works, even one spawned in the same frame. A path waypoint `lookAt` entity is read the same way. When the target is lost (destroyed, recycled slot, no 3D transform, or a pooled actor its pool released), the camera keeps its last rotation. Nothing is thrown: [`camera3d:look-at-lost`](#camera3d-look-at-lost) fires once, and a target with no 3D transform also logs `CAMERA:FOLLOW_TARGET_NO_TRANSFORM` once. A pooled target gives no log: the camera turns toward it again once the pool acquires it.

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

Runs the orbit on `engine:before-update`, the look-at of each camera once it has its place (a camera adjuster of `@gwenjs/camera-core`, for a camera that is active), and registers the `Camera3dService` under `'camera3d'`. On a camera that looks at something, the look-at wins over a `setRotation()` of the same step.

### Without the plugin

A camera is drawn without `Camera3DPlugin`: camera-core is enough. These calls need the plugin, or `Camera3DExtensionSystem` on its own:

- `lookAt()`, `firstPerson()` and `orbit()`
- `followThirdPerson()` with a `lookAt`
- `playPath()` with a `lookAt` on a waypoint

In dev, they throw `GwenPluginNotFoundError` (`CORE:PLUGIN_NOT_FOUND`) without it, and the camera keeps what it did. In production there is no check: the camera still follows its target or plays its path, but it does not turn. `lookAt()` has no effect, and `orbit()` stops the follow or the path and leaves the camera where it is.

```txt
[lookAt()] Plugin or service "@gwenjs/camera3d" is not installed.
Fix: Add this line to gwen.config.ts: modules: [camera3d()]. With no config file, await engine.use(Camera3DPlugin()) before the first scene.
```

In the setup of a plugin or a system before the start, the plugin can still come: `engine.start()` rejects if it did not. In a scene, or on a running engine, it has to be there at the call: one that is installed just after is too late. A scene that installs `Camera3DExtensionSystem` with `useSystem()` makes these calls in `onEnter`, not in its factory nor in the setup of its systems.

---

## `Camera3dService`

Registered under `'camera3d'` by `Camera3DPlugin`. Use this outside composable contexts.

```ts
const service = engine.inject('camera3d')
const handle = service.getCamera3dHandle(opts?)
```

`getCamera3dHandle(opts?)` accepts the same options as `use3DCamera()` and returns a `Camera3DHandle | null`. Returns `null` (and logs a warning) if the viewport is not found. Unlike `use3DCamera()`, no cleanup is registered — you own the entity lifecycle.

---

## Hooks

`Camera3DHooks` lists the runtime hooks of `@gwenjs/camera3d`. Importing the package types them on `engine.hooks`.

### `camera3d:look-at-lost`

Fired on `engine:after-update` when an active camera loses the entity it looks at (`lookAt`, `firstPerson` or a path waypoint `lookAt`), and again if that camera is made active again. The camera keeps its last rotation.

```ts
engine.hooks.hook('camera3d:look-at-lost', ({ cameraId, targetId, reason }) => {
  // reason: 'destroyed' | 'no-transform' | 'dormant'
})
```

| Field | Type | Description |
|-------|------|-------------|
| `cameraId` | `EntityId` | The camera that lost its target |
| `targetId` | `EntityId` | The entity it looked at |
| `reason` | `"destroyed" \| "no-transform" \| "dormant"` | `"destroyed"`: the entity was destroyed or its slot recycled. `"no-transform"`: the entity is alive with no 3D transform; `CAMERA:FOLLOW_TARGET_NO_TRANSFORM` is also logged once. `"dormant"`: the entity is a pooled actor its pool released; nothing is logged, and the camera turns toward it again once the pool acquires it. A pooled actor needs at least one component row for the pool to mark it dormant. |

It fires once per camera and target. A camera that holds a `lookAt` and a path waypoint `lookAt` tells each of them. It fires again after the camera looked at something else and came back, or for a new target lost later. It also fires again when the pool acquires the same pooled actor and releases it again. A target spawned in the same frame is not lost.

---

## Types

### `Use3DCameraOpts`

```ts
interface Use3DCameraOpts {
  viewport?: string       // default: 'main'
  priority?: number       // default: 0
  position?: Vec3         // default: none, it starts on what it follows
  bounds?: Box | BoundsOpts3D & { holds?: 'view' | 'center' } // default: none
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
  holds?: 'view' | 'center' // orthographic only, default 'view'
}
```

### `Camera3dOptions`

The options of the module. `@gwenjs/camera3d/module` exports this type too.

```ts
interface Camera3dOptions {
  layers?: {
    main?: { order?: number }
  }
}
```
