/** The calls of a camera handle that need the frame of `Camera3DPlugin`, without it (#47). Real engine, real scenes. */
import { Camera, CameraCorePlugin } from "@gwenjs/camera-core";
import { createRealEngine, startScenes } from "@gwenjs/core/testing";
import type { RealEngineHandle } from "@gwenjs/core/testing";
import { RenderHostPlugin } from "@gwenjs/renderer-core";
import { createEntityId } from "@gwenjs/schema";
import type { EntityId, GwenPluginEngine } from "@gwenjs/schema";
import { afterEach, describe, expect, it } from "vitest";
import { useEngine } from "#gwen/core";
import type { GwenEngine } from "#gwen/core";
import { defineActor, definePrefab, useActor, useTransform3D } from "#gwen/actor";
import { defineScene, onEnter, useSystem } from "#gwen/scene";
import { defineSystem, onUpdate, useService } from "#gwen/system";
import { Camera3DExtensionSystem } from "../src/camera3d-extension-system.js";
import { createCamera3DHandle } from "../src/camera3d-handle.js";
import { LookAtTarget, NO_TARGET, OrbitBehavior } from "../src/components.js";
import { Camera3DPlugin } from "../src/plugin.js";
import type { Camera3DHandle } from "../src/types.js";
import { use3DCamera } from "../src/use-3d-camera.js";
import { viewOf } from "./support/cameras.js";

const opened: RealEngineHandle[] = [];
afterEach(async () => {
  for (const handle of opened.splice(0)) await handle.dispose();
});

type Call = (camera: Camera3DHandle, hero: EntityId) => void;
const point = { x: 5, y: 0, z: 0 };
const still = { x: 0, y: 0, z: 0 };

/** Each call that does nothing without the plugin: the name in the message, and the call. */
const NEEDS: Record<string, [call: string, run: Call]> = {
  "lookAt a point": ["lookAt", (camera) => camera.lookAt(point)],
  "lookAt an entity": ["lookAt", (camera, hero) => camera.lookAt(hero)],
  firstPerson: ["firstPerson", (camera, hero) => camera.firstPerson(hero)],
  orbit: ["orbit", (camera) => camera.orbit({ target: still, radius: 5, speed: 0, elevation: 0 })],
  "followThirdPerson with a lookAt": [
    "followThirdPerson",
    (camera, hero) => camera.followThirdPerson(hero, { lookAt: hero }),
  ],
  "playPath with the lookAt of its second waypoint": [
    "playPath",
    (camera) =>
      camera.playPath([
        { position: still, duration: 1 },
        { position: still, duration: 1, lookAt: point },
      ]),
  ],
};

/** What works without the plugin: camera-core does it. */
const FREE: Record<string, Call> = {
  follow: (camera, hero) => camera.follow(hero),
  "followThirdPerson without a lookAt": (camera, hero) => camera.followThirdPerson(hero),
  setRotation: (camera) => camera.setRotation(0, 1, 0),
  "a path with a fov": (camera) =>
    camera.playPath([
      { position: still, duration: 0.01, fov: 0.5 },
      { position: point, duration: 0.01, fov: 0.5 },
    ]),
};

/** What the game reads: the code, the call, and the line to write. */
const refusal = (call: string) => ({
  code: "CORE:PLUGIN_NOT_FOUND",
  pluginName: "@gwenjs/camera3d",
  message: expect.stringMatching(
    new RegExp(`\\[${call}\\(\\)\\][^]*gwen\\.config\\.ts: modules: \\[camera3d\\(\\)\\]`),
  ),
});

const Hero = defineActor("MissingPluginHero", definePrefab([]), () => {
  useTransform3D().setPosition(40, 2, -20);
});

/** A real engine with the render host, camera-core and an actor to film. No `Camera3DPlugin`. */
async function open(): Promise<GwenEngine> {
  const handle = await createRealEngine({ variant: "light", maxEntities: 64, scenes: true });
  opened.push(handle);
  await handle.engine.use(RenderHostPlugin());
  await handle.engine.use(CameraCorePlugin());
  await handle.engine.use(Hero._plugin);
  return handle.engine;
}

/** Starts the engine on one scene, whose factory runs `level`. */
async function play(engine: GwenEngine, level: () => void = () => {}): Promise<void> {
  const Level = defineScene("PluginMissingLevel", level);
  await startScenes(engine, (scenes) => scenes.register(Level), "PluginMissingLevel");
  await engine.startExternal();
}

/** What `run` throws or rejects with, or `undefined`. */
async function failure(run: () => unknown): Promise<unknown> {
  try {
    await run();
    return undefined;
  } catch (error) {
    return error;
  }
}

/** Runs `call` on a camera of a scene, in its `onEnter`. Returns what the call threw. */
async function callInScene(engine: GwenEngine, call: Call): Promise<unknown> {
  let error: unknown = "not called";
  await play(engine, () => {
    const camera = use3DCamera();
    const hero = useActor(Hero);
    onEnter(async () => {
      const id = hero.spawn();
      error = await failure(() => call(camera, id));
    });
  });
  return error;
}

/** A system whose setup makes a camera and runs `call`, before any scene and before the start. */
const Filming = (call: (camera: Camera3DHandle) => void) =>
  defineSystem("Filming", () => call(use3DCamera()))();

/** The two components, as a game writes them itself. */
const LOOK = { entityId: NO_TARGET, fixedX: 5, fixedY: 0, fixedZ: 0, syncRotation: 0 };
const ORBIT = {
  targetX: 0,
  targetY: 0,
  targetZ: 0,
  radius: 5,
  speed: 0,
  elevation: 0,
  autoRotate: 0,
  angle: 0,
};

/** A camera made on `engine` from outside, with no scene and no system. */
function cameraOf(engine: GwenEngine): { id: EntityId; camera: Camera3DHandle } {
  const id = engine.createEntity();
  engine.addComponent(id, Camera, { active: 1 });
  return { id, camera: createCamera3DHandle(id, engine, engine.logger) };
}

describe("a call that needs Camera3DPlugin, without it", () => {
  it.each(Object.entries(NEEDS))("%s throws at the call", async (_name, [call, run]) => {
    expect(await callInScene(await open(), run)).toMatchObject(refusal(call));
  });

  it("throws at the call in a frame of a running game", async () => {
    const engine = await open();
    const seen: unknown[] = [];
    const Aim = defineSystem("LevelAim", () => {
      const camera = use3DCamera();
      onUpdate(async () => void seen.push(await failure(() => camera.lookAt(point))));
    });
    await play(engine, () => useSystem(Aim()));

    await engine.advance(1 / 60);

    expect(seen).toMatchObject([refusal("lookAt")]);
  });

  it.each(Object.entries(NEEDS).filter(([, [call]]) => call !== "orbit"))(
    "%s changes nothing when it throws: the orbit goes on",
    async (_name, [, run]) => {
      const engine = await open();
      await engine.use(Camera3DPlugin());
      const made: { camera?: Camera3DHandle; hero?: EntityId } = {};
      await callInScene(engine, (camera, hero) => {
        Object.assign(made, { camera, hero });
        camera.orbit({ target: still, radius: 5, speed: 1, elevation: 0, autoRotate: true });
      });
      await engine.unuse("@gwenjs/camera3d");
      const { camera, hero } = made;
      if (camera === undefined || hero === undefined) throw new Error("no camera");

      expect(() => run(camera, hero)).toThrow("camera3d()");
      await engine.use(Camera3DPlugin());
      await engine.advance(1 / 60);
      const angle = camera.getOrbitAngle() ?? Number.NaN;
      expect(angle).toBeGreaterThan(0);
      expect(viewOf(engine).position).toEqual({
        x: expect.closeTo(5 * Math.sin(angle), 5),
        y: 0,
        z: expect.closeTo(5 * Math.cos(angle), 5),
      });
    },
  );

  it("changes nothing when it throws: the camera still follows", async () => {
    const engine = await open();
    await callInScene(engine, (camera, hero) => {
      camera.follow(hero);
      camera.orbit({ target: still, radius: 5, speed: 0, elevation: 0 });
    });

    await engine.advance(1 / 60);

    expect(viewOf(engine).position).toEqual({ x: 40, y: 2, z: -20 });
  });

  it.each([
    ["followThirdPerson with a lookAt", "The lookAt option"],
    ["playPath with the lookAt of its second waypoint", "The lookAt of a waypoint"],
  ])("%s: the message says which part of the call needs the plugin", async (name, part) => {
    const run = NEEDS[name]?.[1] ?? (() => {});

    expect(await callInScene(await open(), run)).toMatchObject({
      message: expect.stringContaining(`${part} needs the plugin "@gwenjs/camera3d"`),
    });
  });

  it.each(["lookAt a point", "orbit", "playPath with the lookAt of its second waypoint"])(
    "%s in a system: the start is refused when the plugin never came",
    async (name) => {
      const engine = await open();
      const [call, run] = NEEDS[name] ?? ["", () => {}];
      const nobody = createEntityId(0, 0);
      await engine.use(Filming((camera) => run(camera, nobody)));

      expect(await failure(() => play(engine))).toMatchObject(refusal(call));
    },
  );

  it.each<[string, (setup: GwenPluginEngine) => GwenPluginEngine]>([
    ["useEngine()", () => useEngine()],
    ["the engine of its setup", (setup) => setup],
  ])("refuses the start when a plugin called it on a handle it built with %s", async (_, pick) => {
    const engine = await open();
    await engine.use({
      name: "own-camera",
      setup(setup: GwenPluginEngine) {
        const own = pick(setup);
        const id = own.createEntity();
        own.addComponent(id, Camera, { active: 1 });
        createCamera3DHandle(id, own, setup.logger).lookAt(point);
      },
    });

    expect(await failure(() => play(engine))).toMatchObject(refusal("lookAt"));
  });

  it("refuses the start when the plugin left after the call", async () => {
    const engine = await open();
    await engine.use(Camera3DPlugin());
    const Own = defineSystem("FilmingByService", () =>
      useService("camera3d").getCamera3dHandle()?.lookAt(point),
    );
    await engine.use(Own());
    await engine.unuse("@gwenjs/camera3d");

    expect(await failure(() => play(engine))).toMatchObject(refusal("lookAt"));
  });

  it("names the look-at that stays, not a later path that aims no more", async () => {
    const engine = await open();
    await engine.use(
      Filming((camera) => {
        camera.lookAt(point);
        camera.playPath([{ position: still, duration: 1, lookAt: point }]);
        camera.playPath([{ position: still, duration: 1 }]);
      }),
    );

    expect(await failure(() => play(engine))).toMatchObject(refusal("lookAt"));
  });

  it("names the last call that still counts, when the start is refused", async () => {
    const engine = await open();
    await engine.use(
      Filming((camera) => {
        camera.lookAt(point);
        camera.orbit({ target: still, radius: 5, speed: 0, elevation: 0 });
      }),
    );

    expect(await failure(() => play(engine))).toMatchObject(refusal("orbit"));
  });

  it("answers for its own engine when another one has the plugin", async () => {
    const other = await open();
    await other.use(Camera3DPlugin());
    const engine = await open();
    const look: Call = (camera) => camera.lookAt(point);

    expect(await callInScene(engine, look)).toMatchObject(refusal("lookAt"));
    expect(await callInScene(other, look)).toBeUndefined();
  });

  it("refuses the start of the engine of the camera, not of the one in context", async () => {
    const context = await open();
    await context.use(Camera3DPlugin());
    const engine = await open();
    const { camera } = cameraOf(engine);
    context.run(() => camera.lookAt(point));

    expect(await failure(() => play(engine))).toMatchObject(refusal("lookAt"));
    expect(await failure(() => play(context))).toBeUndefined();
  });

  it("refuses a path that aims, when the game added a look-at and an orbit itself", async () => {
    const engine = await open();
    const { id, camera } = cameraOf(engine);
    camera.playPath([{ position: still, duration: 1, lookAt: point }]);
    engine.addComponent(id, LookAtTarget, LOOK);
    const refused = await failure(() => play(engine));

    const second = await open();
    const orbited = cameraOf(second);
    orbited.camera.playPath([{ position: still, duration: 1, lookAt: point }]);
    second.addComponent(orbited.id, OrbitBehavior, ORBIT);

    expect([refused, await failure(() => play(second))]).toMatchObject([
      refusal("playPath"),
      refusal("playPath"),
    ]);
  });
});

describe("a call is not refused by mistake", () => {
  it.each(Object.entries(FREE))("%s, without the plugin", async (_name, run) => {
    expect(await callInScene(await open(), run)).toBeUndefined();
  });

  it.each(Object.entries(NEEDS))("%s, with the plugin", async (_name, [, run]) => {
    const engine = await open();
    await engine.use(Camera3DPlugin());

    expect(await callInScene(engine, run)).toBeUndefined();
  });

  it("with Camera3DExtensionSystem alone, in the scene of the camera", async () => {
    const engine = await open();
    let error: unknown = "not called";
    await play(engine, () => {
      useSystem(Camera3DExtensionSystem());
      const camera = use3DCamera();
      onEnter(async () => {
        error = await failure(() => camera.lookAt(point));
      });
    });
    await engine.advance(1 / 60);

    expect({ error, turn: viewOf(engine).rotation.y }).toEqual({
      error: undefined,
      turn: expect.closeTo(-Math.PI / 2, 5),
    });
  });

  it("in a system installed before the plugin", async () => {
    const engine = await open();
    await engine.use(Filming((camera) => camera.lookAt(point)));
    await engine.use(Camera3DPlugin());
    await play(engine);
    await engine.advance(1 / 60);

    expect(viewOf(engine).rotation.y).toBeCloseTo(-Math.PI / 2, 5);
  });

  it("when a later call took the look-at away before the start", async () => {
    const engine = await open();
    await engine.use(
      Filming((camera) => {
        camera.lookAt(point);
        camera.setPosition(1, 2, 3);
      }),
    );

    expect(await failure(() => play(engine))).toBeUndefined();
  });

  it("when a later path with no lookAt took the first one away before the start", async () => {
    const engine = await open();
    await engine.use(
      Filming((camera) => {
        camera.playPath([{ position: point, duration: 1, lookAt: point }]);
        camera.playPath([{ position: point, duration: 1 }]);
      }),
    );

    expect(await failure(() => play(engine))).toBeUndefined();
  });

  it("in the teardown of a plugin that leaves after Camera3DPlugin", async () => {
    const engine = await open();
    let last: unknown = "not called";
    await engine.use({
      name: "Closing",
      setup() {},
      teardown: async () => void (last = await failure(() => camera.lookAt(point))),
    });
    await engine.use(Camera3DPlugin());
    const { camera } = cameraOf(engine);
    await play(engine);

    await engine.stop();

    expect(last).toBeUndefined();
  });

  it("when the system that called it left before the start", async () => {
    const engine = await open();
    await engine.use(Filming((camera) => camera.lookAt(point)));
    await engine.unuse("Filming");

    expect(await failure(() => play(engine))).toBeUndefined();
  });
});
