/**
 * A look-at aims from the place that the camera has in the picture. Real engine, camera-core and
 * camera3D: each rotation is read in the pushed view.
 */
import { addCameraAdjuster, Camera, CameraPath, setCameraPath } from "@gwenjs/camera-core";
import type { Vec3 } from "@gwenjs/math";
import { createEntityId } from "@gwenjs/schema";
import type { EntityId } from "@gwenjs/schema";
import type { GwenEngine } from "#gwen/core";
import { defineActor, definePrefab, useTransform3D } from "#gwen/actor";
import { onUpdate } from "#gwen/system";
import { afterEach, describe, expect, it } from "vitest";
import { Camera3DExtensionSystem } from "../src/camera3d-extension-system.js";
import { Camera3DPlugin } from "../src/plugin.js";
import {
  advanceFrames,
  bootEngine,
  cameraOn,
  stopEngines,
  targetAt,
  viewOf,
} from "./support/cameras.js";

afterEach(stopEngines);

const ORIGIN: Vec3 = { x: 0, y: 0, z: 0 };

/** Runs 1 unit along x at each step. */
const Runner = defineActor("LookAtRunner", definePrefab([]), () => {
  const transform = useTransform3D();
  let x = 0;
  transform.setPosition(x, 0, 0);
  onUpdate(() => {
    x += 1;
    transform.setPosition(x, 0, 0);
  });
});

/** The pitch and yaw of the view `viewportId`, to 4 decimals. */
function aimOf(engine: GwenEngine, viewportId = "main"): number[] {
  const turn = engine.inject("cameraManager").get(viewportId)?.worldTransform.rotation;
  return [turn?.x, turn?.y].map((angle) => Number(angle?.toFixed(4)) + 0);
}

/** The pitch and yaw that look from `from` to `to`, to 4 decimals. */
function aim(from: Vec3, to: Vec3): number[] {
  const [x, y, z] = [to.x - from.x, to.y - from.y, to.z - from.z];
  const angles = [Math.atan2(y, Math.hypot(x, z)), Math.atan2(-x, -z)];
  return angles.map((angle) => Number(angle.toFixed(4)) + 0);
}

/** Runs `play` once, in the next `engine:update`. */
function inNextUpdate(engine: GwenEngine, play: () => void): void {
  const remove = engine.hooks.hook("engine:update", () => {
    remove();
    play();
  });
}

describe("a look-at aims from the place of the picture", () => {
  it("a camera that glides, with a lookAt of a point", async () => {
    const engine = await bootEngine();
    const camera = cameraOn(engine, { position: { x: 0, y: 0, z: 10 } });
    camera.follow(targetAt(engine, { x: 100, y: 30, z: 10 }), { lerp: 0.2 });
    camera.lookAt(ORIGIN);
    for (let step = 0; step < 4; step += 1) {
      await advanceFrames(engine, 1);
      expect(aimOf(engine)).toEqual(aim(viewOf(engine).position, ORIGIN));
    }
    expect(viewOf(engine).position.x).toBeGreaterThan(20);
  });

  it("a camera that glides behind a target that moves, with a lookAt of it", async () => {
    const engine = await bootEngine();
    await engine.use(Runner._plugin);
    const camera = cameraOn(engine, { position: { x: -20, y: 0, z: 6 } });
    const runner = engine.run(() => Runner._plugin.spawn());
    const offset = { x: 0, y: 0, z: 6 };
    camera.followThirdPerson(runner, { offset, offsetSpace: "world", lerp: 0.5, lookAt: runner });
    await advanceFrames(engine, 2);
    for (let step = 0; step < 3; step += 1) {
      const before = viewOf(engine).position.x;
      await advanceFrames(engine, 1);
      const { position } = viewOf(engine);
      // The follow covers half of the way: the runner is twice as far as the camera went.
      const seen = { x: before + 2 * (position.x - before), y: 0, z: 0 };
      expect(aimOf(engine)).toEqual(aim(position, seen));
    }
  });

  it("the last step of a path aims from the end of the path, then keeps that aim", async () => {
    const engine = await bootEngine();
    const camera = cameraOn(engine, { position: { x: 0, y: 0, z: 10 } });
    camera.playPath([{ position: { x: 10, y: 0, z: 0 }, duration: 0, lookAt: ORIGIN }]);
    await advanceFrames(engine, 1);
    expect(viewOf(engine).position).toEqual({ x: 10, y: 0, z: 0 });
    expect(aimOf(engine)).toEqual([0, 1.5708]);
    await advanceFrames(engine, 2);
    expect(aimOf(engine)).toEqual([0, 1.5708]);
  });

  it("a waypoint that is reached is looked from with its own lookAt", async () => {
    const engine = await bootEngine();
    const camera = cameraOn(engine, { position: { x: 0, y: 0, z: 10 } });
    camera.playPath([
      { position: { x: 10, y: 0, z: 0 }, duration: 0, lookAt: ORIGIN },
      { position: { x: 10, y: 0, z: 0 }, duration: 9, lookAt: { x: 20, y: 0, z: 0 } },
    ]);
    await advanceFrames(engine, 1);
    expect(aimOf(engine)).toEqual([0, 1.5708]);
    await advanceFrames(engine, 1);
    expect(aimOf(engine)).toEqual([0, -1.5708]);
  });
});

describe("a rotation written in onComplete", () => {
  // The last one is the rotation that the camera had before the path.
  it.each([
    [false, 0.5, 0.25],
    [true, 0.5, 0.25],
    [false, 0, 0],
  ])("is seen one step after the end, and stays (moves: %s, to %d, %d)", async (moves, x, y) => {
    const engine = await bootEngine();
    const camera = cameraOn(engine, { position: { x: 0, y: 0, z: 10 } });
    const end = { x: 10, y: 0, z: 0 };
    const onComplete = (): void => {
      if (moves) camera.setPosition(1, 2, 3);
      camera.setRotation(x, y, 0);
    };
    camera.playPath([{ position: end, duration: 0, lookAt: ORIGIN }], { onComplete });
    await advanceFrames(engine, 1);
    // The picture of the end: place and aim of the path, nothing of the callback.
    expect([viewOf(engine).position, aimOf(engine)]).toEqual([end, [0, 1.5708]]);
    for (let step = 0; step < 2; step += 1) {
      await advanceFrames(engine, 1);
      const place = moves ? { x: 1, y: 2, z: 3 } : end;
      expect([viewOf(engine).position, aimOf(engine)]).toEqual([place, [x, y]]);
    }
  });
});

it("setRotation() at each update: the lookAt of a path wins to its last step", async () => {
  const engine = await bootEngine();
  const camera = cameraOn(engine, { position: { x: 0, y: 0, z: 10 } });
  camera.playPath([{ position: { x: 10, y: 0, z: 0 }, duration: 2.5 / 60, lookAt: ORIGIN }]);
  engine.hooks.hook("engine:update", () => camera.setRotation(0.5, 0.25, 0));
  for (let step = 0; step < 3; step += 1) {
    await advanceFrames(engine, 1);
    expect(aimOf(engine)).toEqual(aim(viewOf(engine).position, ORIGIN));
  }
  expect(viewOf(engine).position).toEqual({ x: 10, y: 0, z: 0 });
  await advanceFrames(engine, 1);
  expect(aimOf(engine)).toEqual([0.5, 0.25]); // the path is over
});

describe("a verb called in onUpdate, during a path that looks at a point", () => {
  async function onPath() {
    const engine = await bootEngine();
    const camera = cameraOn(engine, { position: { x: 0, y: 0, z: 10 } });
    camera.playPath([{ position: { x: 10, y: 0, z: 0 }, duration: 9, lookAt: ORIGIN }]);
    await advanceFrames(engine, 2);
    return { engine, camera };
  }

  it("setPosition() then setRotation(): the path does not turn the camera any more", async () => {
    const { engine, camera } = await onPath();
    inNextUpdate(engine, () => {
      camera.setPosition(0, 0, 0);
      camera.setRotation(0.5, 0.25, 0);
    });
    await advanceFrames(engine, 1);
    expect(aimOf(engine)).toEqual([0.5, 0.25]);
  });

  it("the component of the path removed: the path does not turn the camera any more", async () => {
    const { engine, camera } = await onPath();
    engine.removeComponent(createEntityId(0, 0), CameraPath); // the one entity of this engine
    camera.setRotation(0.5, 0.25, 0);
    await advanceFrames(engine, 2);
    expect(aimOf(engine)).toEqual([0.5, 0.25]);
  });

  it("setPosition() alone: the camera keeps the aim that it had", async () => {
    const { engine, camera } = await onPath();
    const before = aimOf(engine);
    inNextUpdate(engine, () => camera.setPosition(0, 50, 1));
    await advanceFrames(engine, 1);
    expect(viewOf(engine).position).toEqual({ x: 0, y: 50, z: 1 });
    expect(aimOf(engine)).toEqual(before);
  });

  it("playPath(): the first step looks at the point of the new path", async () => {
    const { engine, camera } = await onPath();
    const point = { x: 50, y: 5, z: 0 };
    inNextUpdate(engine, () =>
      camera.playPath([{ position: { x: 10, y: 0, z: 0 }, duration: 9, lookAt: point }]),
    );
    await advanceFrames(engine, 1);
    expect(aimOf(engine)).toEqual(aim(viewOf(engine).position, point));
  });

  it("playPath() of one step: the camera looks at the point of the new path", async () => {
    const { engine, camera } = await onPath();
    const cut = { position: { x: 0, y: 50, z: 1 }, duration: 0, lookAt: { x: 0, y: 0, z: 100 } };
    inNextUpdate(engine, () => camera.playPath([cut]));
    await advanceFrames(engine, 1);
    expect(viewOf(engine).position).toEqual(cut.position);
    expect(aimOf(engine)).toEqual(aim(cut.position, cut.lookAt));
    await advanceFrames(engine, 2);
    expect(aimOf(engine)).toEqual(aim(cut.position, cut.lookAt));
  });
});

describe("a verb called in onWaypoint, at the end of a path that loops", () => {
  // The end of the path is a cut, or takes three steps.
  it.each([0, 3 / 60])("setPosition(): the end of the path aims (%d s)", async (duration) => {
    const engine = await bootEngine();
    const camera = cameraOn(engine, { position: { x: 0, y: 0, z: 10 } });
    const place = { x: 10, y: 0, z: 0 };
    camera.playPath(
      [
        { position: { x: 0, y: 0, z: 10 }, duration: 2 / 60, lookAt: ORIGIN },
        { position: place, duration, lookAt: { x: 20, y: 0, z: 0 } },
      ],
      { loop: true, onWaypoint: (index) => void (index === 1 && camera.setPosition(10, 0, 0)) },
    );
    await advanceFrames(engine, 8);
    expect(viewOf(engine).position).toEqual(place);
    expect(aimOf(engine)).toEqual([0, -1.5708]);
  });

  it("playPath(): the new path aims from its own first step", async () => {
    const engine = await bootEngine();
    const camera = cameraOn(engine, { position: { x: 0, y: 0, z: 10 } });
    const next = { position: { x: 0, y: 0, z: 50 }, duration: 0, lookAt: { x: 0, y: 0, z: 100 } };
    camera.playPath([{ position: { x: 10, y: 0, z: 0 }, duration: 0, lookAt: ORIGIN }], {
      loop: true,
      onWaypoint: () => camera.playPath([next]),
    });
    await advanceFrames(engine, 1);
    expect(viewOf(engine).position).toEqual({ x: 10, y: 0, z: 0 });
    expect(aimOf(engine)).toEqual([0, 1.5708]);
    await advanceFrames(engine, 1);
    expect(viewOf(engine).position).toEqual(next.position);
    expect(aimOf(engine)).toEqual(aim(next.position, next.lookAt));
  });
});

it("the end of a path aims, also with an adjuster before the plugin that turns the camera", async () => {
  const engine = await bootEngine();
  await engine.unuse("@gwenjs/camera3d");
  let roll = 0;
  addCameraAdjuster(engine, "roll", (camera) => {
    roll += 0.1;
    camera.rotZ = roll;
  });
  await engine.use(Camera3DPlugin());
  const camera = cameraOn(engine);
  camera.playPath([{ position: { x: 10, y: 0, z: 0 }, duration: 0, lookAt: ORIGIN }]);
  await advanceFrames(engine, 1);
  expect(aimOf(engine)).toEqual([0, 1.5708]);
});

it("a path started in onUpdate looks at the point of its first waypoint, also when it is played again", async () => {
  const engine = await bootEngine();
  const camera = cameraOn(engine);
  const place = { x: 10, y: 0, z: 0 };
  const waypoints = [
    { position: place, duration: 0, lookAt: ORIGIN },
    { position: place, duration: 9, lookAt: { x: 20, y: 0, z: 0 } },
  ];
  for (let play = 0; play < 2; play += 1) {
    inNextUpdate(engine, () => camera.playPath(waypoints));
    await advanceFrames(engine, 1);
    expect(aimOf(engine)).toEqual([0, 1.5708]);
    await advanceFrames(engine, 2);
    expect(aimOf(engine)).toEqual([0, -1.5708]);
  }
});

it("a path of one step, started in onUpdate, does not take the lookAt of the path before it", async () => {
  const engine = await bootEngine();
  const camera = cameraOn(engine, { position: { x: 0, y: 0, z: 10 } });
  const end = { position: { x: 10, y: 0, z: 0 }, duration: 0, lookAt: ORIGIN };
  camera.playPath([end, end]);
  await advanceFrames(engine, 3);
  inNextUpdate(engine, () => camera.playPath([{ position: { x: 0, y: 0, z: 10 }, duration: 0 }]));
  await advanceFrames(engine, 1);
  expect(viewOf(engine).position).toEqual({ x: 0, y: 0, z: 10 });
  expect(aimOf(engine)).toEqual([0, 1.5708]); // toward the origin, it would be 0
});

it("the data of a path that ended, set again in onUpdate, looks at the point of its first waypoint", async () => {
  const engine = await bootEngine();
  cameraOn(engine);
  const camera = createEntityId(0, 0); // the one entity of this engine
  const position = { x: 10, y: 0, z: 0 };
  const waypoints = [
    { position, duration: 0, lookAt: ORIGIN },
    { position, duration: 0, lookAt: { x: 20, y: 0, z: 0 } },
  ];
  const data = { waypoints, opts: {}, elapsed: 0 };
  for (let play = 0; play < 2; play += 1) {
    inNextUpdate(engine, () => {
      setCameraPath(engine, camera, data);
      engine.addComponent(camera, CameraPath, { index: 0, progress: 0 });
    });
    await advanceFrames(engine, 1);
    expect(aimOf(engine)).toEqual([0, 1.5708]);
    await advanceFrames(engine, 2);
    expect(aimOf(engine)).toEqual([0, -1.5708]);
  }
});

describe("each camera has its own look-at", () => {
  it("two cameras on two viewports", async () => {
    const engine = await bootEngine();
    engine.inject("viewportManager").set("side", { x: 0, y: 0, width: 1, height: 1 });
    cameraOn(engine).lookAt(targetAt(engine, { x: -10, y: 0, z: 0 }));
    cameraOn(engine, { viewport: "side" }).lookAt({ x: 10, y: 0, z: 0 });
    await advanceFrames(engine, 3);
    expect([aimOf(engine), aimOf(engine, "side")]).toEqual([
      [0, 1.5708],
      [0, -1.5708],
    ]);
  });

  it("two engines, the first one stopped", async () => {
    const [a, b] = [await bootEngine(), await bootEngine()];
    cameraOn(a).lookAt({ x: -10, y: 0, z: 0 });
    const camera = cameraOn(b);
    camera.lookAt({ x: 10, y: 0, z: 0 });
    await advanceFrames(a, 1);
    await advanceFrames(b, 1);
    expect([aimOf(a), aimOf(b)]).toEqual([
      [0, 1.5708],
      [0, -1.5708],
    ]);
    await a.stop();
    camera.lookAt({ x: 0, y: 10, z: -10 });
    await advanceFrames(b, 1);
    expect(aimOf(b)).toEqual([0.7854, 0]);
  });

  it("a point that is not a number keeps the aim, and stops no other look-at", async () => {
    const engine = await bootEngine();
    const codes: string[] = [];
    engine.errors.on((event) => codes.push(event.code));
    engine.inject("viewportManager").set("side", { x: 0, y: 0, width: 1, height: 1 });
    const [camera, side] = [cameraOn(engine), cameraOn(engine, { viewport: "side" })];
    // Entity 0 is a camera: the core lost its view when `side` gained its look-at.
    // https://github.com/gwenjs/gwen/issues/2203
    expect(engine.hasComponent(createEntityId(0, 0), Camera)).toBe(true);
    camera.lookAt({ x: -10, y: 0, z: 0 });
    await advanceFrames(engine, 1);
    camera.lookAt({ x: Number.NaN, y: 0, z: 0 });
    side.lookAt({ x: 10, y: 0, z: 0 });
    await advanceFrames(engine, 2);
    expect([aimOf(engine), aimOf(engine, "side")]).toEqual([
      [0, 1.5708],
      [0, -1.5708],
    ]);
    expect(codes).not.toContain("CORE:PLUGIN_RUNTIME_ERROR");
  });
});

describe("the look-at goes away with the plugin", () => {
  it("unuse() leaves no look-at, and use() again brings one back", async () => {
    const engine = await bootEngine();
    const camera = cameraOn(engine);
    camera.lookAt({ x: -10, y: 0, z: 0 });
    await advanceFrames(engine, 1);
    expect(aimOf(engine)).toEqual([0, 1.5708]);

    await engine.unuse("@gwenjs/camera3d");
    camera.setRotation(0.5, 0.25, 0);
    await advanceFrames(engine, 2);
    expect(aimOf(engine)).toEqual([0.5, 0.25]);

    const lost: EntityId[] = [];
    engine.hooks.hook("camera3d:look-at-lost", ({ targetId }) => void lost.push(targetId));
    await engine.use(Camera3DPlugin());
    const bare = engine.createEntity();
    camera.lookAt(bare);
    await advanceFrames(engine, 3);
    expect(lost).toEqual([bare]);
  });
});

it("no adjuster is left once the plugin or the system is removed", async () => {
  const engine = await bootEngine();
  cameraOn(engine).lookAt({ x: -10, y: 0, z: 0 });
  // camera-core gives one object to every adjuster: count who reads its `cameraId`.
  let reads = 0;
  let counts = false;
  addCameraAdjuster(engine, "count", (camera) => {
    if (counts) return;
    counts = true;
    let id = camera.cameraId;
    Object.defineProperty(camera, "cameraId", {
      get: () => {
        reads += 1;
        return id;
      },
      set: (next: EntityId) => {
        id = next;
      },
    });
  });
  const readsOf = async (steps: number): Promise<number> => {
    reads = 0;
    await advanceFrames(engine, steps);
    return reads;
  };
  await advanceFrames(engine, 1);
  expect(await readsOf(5)).toBe(5);
  await engine.unuse("@gwenjs/camera3d");
  expect(await readsOf(5)).toBe(0);
  await engine.use(Camera3DExtensionSystem());
  expect(await readsOf(5)).toBe(5);
  await engine.unuse("Camera3DExtensionSystem");
  expect(await readsOf(5)).toBe(0);
});

it("a camera made active faces its target from the first step", async () => {
  const engine = await bootEngine(); // nothing else reads a 3D pose
  const [first, next] = [cameraOn(engine), cameraOn(engine)];
  next.deactivate();
  next.lookAt(targetAt(engine, { x: -10, y: 0, z: 0 }));
  await advanceFrames(engine, 5);
  first.deactivate();
  next.activate();
  await advanceFrames(engine, 1);
  expect(aimOf(engine)).toEqual([0, 1.5708]);
});

describe("a lost target of a camera that is not live", () => {
  it("is told when the camera is live, and again when it comes back", async () => {
    const engine = await bootEngine();
    const reasons: string[] = [];
    engine.hooks.hook("camera3d:look-at-lost", ({ reason }) => void reasons.push(reason));
    const camera = cameraOn(engine);
    camera.lookAt(engine.createEntity());
    camera.deactivate();
    await advanceFrames(engine, 2);
    expect(reasons).toEqual([]);
    camera.activate();
    await advanceFrames(engine, 2);
    expect(reasons).toEqual(["no-transform"]);
    camera.deactivate();
    await advanceFrames(engine, 2);
    camera.activate();
    await advanceFrames(engine, 2);
    expect(reasons).toEqual(["no-transform", "no-transform"]);
  });

  it("the handler can destroy the camera", async () => {
    const engine = await bootEngine();
    const camera = cameraOn(engine);
    engine.hooks.hook("camera3d:look-at-lost", ({ cameraId }) => engine.destroyEntity(cameraId));
    camera.lookAt(engine.createEntity());
    await advanceFrames(engine, 2);
    expect(engine.inject("cameraManager").get("main")).toBeUndefined();
  });
});
