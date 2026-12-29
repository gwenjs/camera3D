/** The camera on the first pictures of a level. Real engine, real scenes, camera-core and camera3D. */
import { Camera, CameraCorePlugin } from "@gwenjs/camera-core";
import { createRealEngine, startScenes } from "@gwenjs/core/testing";
import type { RealEngineHandle } from "@gwenjs/core/testing";
import type { Vec3 } from "@gwenjs/math";
import {
  readCameraPose,
  RenderHostPlugin,
  ScreenPlugin,
  StaticSizeProvider,
} from "@gwenjs/renderer-core";
import type { EntityId, GwenSceneNavigator } from "@gwenjs/schema";
import { afterEach, describe, expect, it } from "vitest";
import { defineSystem, onUpdate, useQuery, useService } from "#gwen/system";
import { defineActor, definePrefab, useActor, useTransform3D } from "#gwen/actor";
import { defineScene, onEnter, useScenes, useSystem } from "#gwen/scene";
import { Camera3DExtensionSystem } from "../src/camera3d-extension-system.js";
import { Camera3DPlugin } from "../src/plugin.js";
import type { Box, Camera3DHandle, Use3DCameraOpts } from "../src/types.js";
import { use3DCamera } from "../src/use-3d-camera.js";

const opened: RealEngineHandle[] = [];
afterEach(async () => {
  for (const handle of opened.splice(0)) await handle.dispose();
});

/** The turn of the hero, in radians: one of the three. */
type Turn = { yaw?: number; pitch?: number; roll?: number };

const Hero = defineActor(
  "FirstPictureHero",
  definePrefab([]),
  ({ at, yaw = 0, pitch = 0, roll = 0 }: { at: Vec3 } & Turn) => {
    const transform = useTransform3D();
    transform.setPosition(at.x, at.y, at.z);
    const half = (yaw + pitch + roll) / 2;
    transform.setRotation(
      Math.sin(pitch / 2),
      Math.sin(yaw / 2),
      Math.sin(roll / 2),
      Math.cos(half),
    );
  },
);

type Play = (camera: Camera3DHandle, hero: EntityId) => void;
const follow: Play = (camera, hero) => camera.follow(hero);

/** Makes the camera of a level. It returns what the level does with the hero in `onEnter`. */
type Film = () => (hero: EntityId) => void;

/** The camera is made with the level, then `play` runs in `onEnter`. */
function filmWith(opts: Use3DCameraOpts, play: Play = follow): Film {
  return () => {
    const camera = use3DCamera(opts);
    return (hero) => play(camera, hero);
  };
}

/** Runs `step` in the `onUpdate` of a system of the level. */
function everyStep(step: () => void): void {
  useSystem(defineSystem("FilmEveryStep", () => onUpdate(step))());
}

/** `start` runs in `onEnter`, then `play` at each step, after the frames of the plugin. */
function filmInUpdate(play: Play, start: Play = () => {}, opts?: Use3DCameraOpts): Film {
  return () => {
    const camera = use3DCamera(opts);
    let target: EntityId | undefined;
    everyStep(() => {
      if (target !== undefined) play(camera, target);
    });
    return (hero) => {
      target = hero;
      start(camera, hero);
    };
  };
}

/** Bounds that stop nothing. */
const ROOM: Box = { x: 0, y: 0, z: -100, width: 100, height: 100, depth: 200 };

/** `filmWith`, with the camera of the service. */
function filmWithService(opts: Use3DCameraOpts): Film {
  return () => {
    const camera = useService("camera3d").getCamera3dHandle(opts);
    return (hero) => camera?.follow(hero);
  };
}

/** Meadow, with its hero at 40,2,-20, then Cave, with its hero at 200,10,0. */
async function openGame(film: Film, turn: Turn = {}, systemAlone = false) {
  const handle = await createRealEngine({
    variant: "light",
    maxEntities: 64,
    scenes: true,
    physicsHz: 60,
  });
  opened.push(handle);
  const { engine } = handle;
  await engine.use(RenderHostPlugin());
  await engine.use(ScreenPlugin({ sizeProvider: StaticSizeProvider({ width: 400, height: 300 }) }));
  await engine.use(CameraCorePlugin());
  await engine.use(systemAlone ? Camera3DExtensionSystem() : Camera3DPlugin());
  await engine.use(Hero.plugin);
  let scenes: GwenSceneNavigator | undefined;
  const level = (name: string, at: Vec3) =>
    defineScene(name, () => {
      scenes = useScenes();
      const actor = useActor(Hero);
      const play = film();
      onEnter(() => play(actor.spawn({ at, ...turn })));
    });
  let places: string[] = [];
  let turns: string[] = [];
  engine.hooks.hook("engine:render", () => {
    const state = engine.inject("cameraManager").get("main");
    if (state === undefined) return void places.push("none");
    const [x, y, z, pitch, yaw, roll] = readCameraPose(engine, state);
    places.push([x, y, z].map((axis) => Number(axis.toFixed(1))).join());
    turns.push([pitch, yaw, roll].map((angle) => Number(angle.toFixed(2))).join());
  });
  await startScenes(
    engine,
    (registry) => {
      registry.register(level("Meadow", { x: 40, y: 2, z: -20 }));
      registry.register(level("Cave", { x: 200, y: 10, z: 0 }));
    },
    "Meadow",
  );
  await engine.startExternal();
  return {
    /** The next `count` pictures: the place of the camera in each, and its pitch, yaw and roll. */
    async show(count: number, dt = 1 / 60): Promise<{ places: string[]; turns: string[] }> {
      places = [];
      turns = [];
      for (let i = 0; i < count; i += 1) await engine.advance(dt);
      return { places, turns };
    },
    goToCave: () => scenes?.replace("Cave"),
  };
}

/** The same value on the first three pictures. */
const thrice = (value: string): string[] => [value, value, value];

describe("with no position, the first pictures of a level are on the hero", () => {
  const films: [string, Film][] = [
    ["use3DCamera() and follow() in onEnter", filmWith({})],
    ["getCamera3dHandle() and follow() in onEnter", filmWithService({})],
  ];

  it.each(films)("%s, at the first level and after a replace", async (_name, film) => {
    const { show, goToCave } = await openGame(film);
    expect((await show(3)).places).toEqual(thrice("40,2,-20"));
    await goToCave();
    expect((await show(3)).places).toEqual(thrice("200,10,0"));
  });

  it("a first picture with no fixed step is on the hero too", async () => {
    const { show } = await openGame(filmWith({}));
    expect((await show(1, 1 / 1000)).places).toEqual(["40,2,-20"]);
  });
});

describe("with no position, the first pictures of a level face the look-at", () => {
  const lookAtHero: Play = (camera, hero) => camera.followThirdPerson(hero, { lookAt: hero });
  // 3 above and 6 behind: the camera looks down by atan(3 / 6).
  const behind = { places: thrice("40,5,-14"), turns: thrice("-0.46,0,0") };

  it("followThirdPerson() with a lookAt, called in onEnter", async () => {
    const { show } = await openGame(filmWith({}, lookAtHero));
    expect(await show(3)).toEqual(behind);
  });

  const seated: Use3DCameraOpts = { position: { x: 40, y: 5, z: -14 } };
  it.each<[string, Film]>([
    ["followThirdPerson() with a lookAt", filmWith({}, lookAtHero)],
    ["a position, then lookAt() of the hero", filmWith(seated, (camera, hero) => camera.lookAt(hero))],
    [
      "a position, then lookAt() of a point",
      filmWith(seated, (camera) => camera.lookAt({ x: 40, y: 2, z: -20 })),
    ],
  ])("a first picture with no fixed step: %s", async (_name, film) => {
    const { show } = await openGame(film);
    expect(await show(1, 1 / 1000)).toEqual({ places: ["40,5,-14"], turns: ["-0.46,0,0"] });
  });

  it("a look-at target spawned in the update that films the hero is faced from the next step", async () => {
    const film: Film = () => {
      const camera = use3DCamera();
      const actor = useActor(Hero);
      let filmed = false;
      let target: EntityId | undefined;
      everyStep(() => {
        if (filmed || target === undefined) return;
        filmed = true;
        const seen = actor.spawn({ at: { x: 50, y: 5, z: -14 } });
        camera.followThirdPerson(target, { lookAt: seen });
      });
      return (hero) => {
        target = hero;
      };
    };
    const { show } = await openGame(film);
    // Its pose can be read one step after the spawn, and the second picture still draws the first step.
    expect(await show(3)).toEqual({
      places: thrice("40,5,-14"),
      turns: ["0,0,0", "0,0,0", "0,-1.57,0"],
    });
  });

  it("a verb called inside an open query loop", async () => {
    const film: Film = () => {
      const camera = use3DCamera();
      let target: EntityId | undefined;
      const InLoop = defineSystem("FilmInLoop", () => {
        const cameras = useQuery([Camera]);
        onUpdate(() => {
          for (const _chunk of cameras) if (target !== undefined) lookAtHero(camera, target);
        });
      });
      useSystem(InLoop());
      return (hero) => {
        target = hero;
      };
    };
    expect(await (await openGame(film)).show(3)).toEqual(behind);
  });

  it("the view of an orthographic camera, stopped by the bounds", async () => {
    // 4 by 3 units: the left side at 43 holds the camera at 45.
    const film = filmWith({ projection: { type: "orthographic", zoom: 100 } }, (camera, hero) => {
      lookAtHero(camera, hero);
      camera.setBounds({ minX: 43 });
    });
    const { show } = await openGame(film);
    expect(await show(3)).toEqual({ places: thrice("45,5,-14"), turns: thrice("-0.37,0.69,0") });
  });

  // Each step calls the verb again.
  const inUpdate: [string, Play, { places: string[]; turns: string[] }][] = [
    ["followThirdPerson() with a lookAt", lookAtHero, behind],
    [
      "follow() then lookAt() of a point",
      (camera, hero) => {
        camera.follow(hero);
        camera.lookAt({ x: 50, y: 2, z: -20 });
      },
      { places: thrice("40,2,-20"), turns: thrice("0,-1.57,0") },
    ],
  ];

  it.each(inUpdate)("%s, called in onUpdate", async (_name, play, pictures) => {
    const { show } = await openGame(filmInUpdate(play));
    expect(await show(3)).toEqual(pictures);
  });

  it.each<[string, Turn, string]>([
    ["yaw", { yaw: 1 }, "0,1,0"],
    ["roll", { roll: 1 }, "0,0,1"],
  ])("firstPerson(), called in onUpdate, takes the %s of the hero", async (_name, turn, seen) => {
    const { show } = await openGame(
      filmInUpdate((camera, hero) => camera.firstPerson(hero)),
      turn,
    );
    expect(await show(3)).toEqual({ places: thrice("40,3.7,-20"), turns: thrice(seen) });
  });

  it.each<[string, Play, Turn, string, string]>([
    ["followThirdPerson() with a lookAt", lookAtHero, {}, "40,5,-14", "-0.46,0,0"],
    [
      "firstPerson()",
      (camera, hero) => camera.firstPerson(hero),
      { roll: 1 },
      "40,3.7,-20",
      "0,0,1",
    ],
  ])("%s, once, on a hero spawned in onUpdate", async (_name, play, turn, place, seen) => {
    const film: Film = () => {
      const camera = use3DCamera();
      const actor = useActor(Hero);
      let step = 0;
      everyStep(() => {
        step += 1;
        if (step === 2) play(camera, actor.spawn({ at: { x: 40, y: 2, z: -20 }, ...turn }));
      });
      return () => {};
    };
    const { places, turns } = await (await openGame(film)).show(5);
    const first = places.indexOf(place);
    // Its pose can be read one step after the spawn: the camera stays at the origin until then.
    expect(places.slice(0, first)).toEqual(["0,0,0", "0,0,0"]);
    expect(turns.slice(first)).toEqual(thrice(seen));
  });

  it("Camera3DExtensionSystem alone, with no plugin", async () => {
    const { show } = await openGame(filmWith({}, lookAtHero), {}, true);
    expect(await show(3)).toEqual(behind);
  });

  it("a camera on the point that it looks at keeps a rotation", async () => {
    const film = filmWith({}, (camera, hero) => {
      camera.follow(hero);
      camera.lookAt(hero);
    });
    const { show } = await openGame(film);
    expect(await show(3)).toEqual({ places: thrice("40,2,-20"), turns: thrice("0,0,0") });
  });

  it("activate(), called in onUpdate", async () => {
    const film = filmInUpdate(
      (camera) => camera.activate(),
      (camera, hero) => {
        camera.deactivate();
        lookAtHero(camera, hero);
      },
    );
    const { show } = await openGame(film);
    expect(await show(3)).toEqual(behind);
  });

  it("a hero that is turned: the offset turns with it", async () => {
    const film = filmWith({}, (camera, hero) =>
      camera.followThirdPerson(hero, { offset: { x: 3, y: 3, z: 6 }, lookAt: hero }),
    );
    const { show } = await openGame(film, { yaw: Math.PI / 2 });
    // The hero faces -X: 6 behind it is +X, 3 on its right is -Z.
    expect(await show(3)).toEqual({ places: thrice("46,5,-23"), turns: thrice("-0.42,2.03,0") });
  });

  it("a hero that faces straight up has no heading: the offset is not turned", async () => {
    const { show } = await openGame(filmWith({}, lookAtHero), { pitch: Math.PI / 2 });
    expect(await show(3)).toEqual(behind);
  });

  it("a hero that is turned, with an offset on the world axes", async () => {
    const film = filmWith({}, (camera, hero) => {
      camera.followThirdPerson(hero, { offsetSpace: "world", lookAt: hero });
    });
    const { show } = await openGame(film, { yaw: Math.PI / 2 });
    expect(await show(3)).toEqual(behind);
  });

  // The camera wants to be at 40,5,-14: the bounds stop it on one axis, or on none.
  type Bounds = NonNullable<Use3DCameraOpts["bounds"]>;
  const boxes: [string, Bounds, string, string][] = [
    ["x", { ...ROOM, x: 43 }, "43,5,-14", "-0.42,0.46,0"],
    ["y", { ...ROOM, height: 2 }, "40,2,-14", "0,0,0"],
    ["z", { ...ROOM, depth: 83 }, "40,5,-17", "-0.79,0,0"],
    ["x, the other sides open", { minX: 43 }, "43,5,-14", "-0.42,0.46,0"],
    ["y, the other sides open", { maxY: 2 }, "40,2,-14", "0,0,0"],
    ["z, the other sides open", { maxZ: -17 }, "40,5,-17", "-0.79,0,0"],
    ["no axis: the floor is under it, the top is open", { minY: 0 }, "40,5,-14", "-0.46,0,0"],
  ];

  it.each(boxes)("bounds that stop the camera on %s", async (_axis, box, place, turn) => {
    const stopped = { places: thrice(place), turns: thrice(turn) };
    const play: Play = (camera, hero) => {
      lookAtHero(camera, hero);
      camera.setBounds(box);
    };
    expect(await (await openGame(filmWith({}, play))).show(3)).toEqual(stopped);
    expect(await (await openGame(filmInUpdate(play))).show(3)).toEqual(stopped);
    const asOption = filmWith({ bounds: box }, lookAtHero);
    expect(await (await openGame(asOption)).show(3)).toEqual(stopped);
    const orthographic: Use3DCameraOpts = {
      projection: { type: "orthographic" },
      bounds: { ...box, holds: "center" },
    };
    expect(await (await openGame(filmWith(orthographic, lookAtHero))).show(3)).toEqual(stopped);
  });
});

// The second picture blends the last two steps, so it still draws the first one.
describe("with a position, the camera starts there and glides to the hero", () => {
  it("a position away from the hero", async () => {
    const { show } = await openGame(filmWith({ position: { x: 20, y: 2, z: 0 } }));
    expect((await show(3)).places).toEqual(["22,2,-2", "22,2,-2", "23.8,2,-3.8"]);
  });

  // The camera and the hero are on one line, so the aim from the camera stays the same.
  const position = { x: 20, y: 2, z: 0 };
  const lookToo: Play = (camera, hero) => {
    camera.follow(hero);
    camera.lookAt(hero);
  };

  it.each<[string, Film, string[]]>([
    ["onEnter", filmWith({ position }, lookToo), thrice("0,-0.79,0")],
    ["onUpdate", filmInUpdate(lookToo, undefined, { position }), thrice("0,-0.79,0")],
  ])("a position and a lookAt, called in %s", async (_name, film, turns) => {
    const { show } = await openGame(film);
    expect(await show(3)).toEqual({ places: ["22,2,-2", "22,2,-2", "23.8,2,-3.8"], turns });
  });

  it.each([
    ["use3DCamera()", filmWith],
    ["getCamera3dHandle()", filmWithService],
  ])("the origin is a position, for %s", async (_name, film) => {
    const { show } = await openGame(film({ position: { x: 0, y: 0, z: 0 } }));
    expect((await show(3)).places).toEqual(["4,0.2,-2", "4,0.2,-2", "7.6,0.4,-3.8"]);
  });

  // The type asks for the three axes: such a position comes from data, here a level file.
  it.each([
    ['{ "x": 20 }', ["22,0.2,-2", "22,0.2,-2", "23.8,0.4,-3.8"]],
    ['{ "y": 20 }', ["4,18.2,-2", "4,18.2,-2", "7.6,16.6,-3.8"]],
  ])("an axis left out of the position is 0: %s", async (file, places) => {
    const position: Vec3 = JSON.parse(file);
    const { show } = await openGame(filmWith({ position }));
    expect((await show(3)).places).toEqual(places);
  });

  it("setPosition gives the camera a position", async () => {
    const film = filmWith({}, (camera, hero) => {
      camera.setPosition(20, 2, 0);
      camera.follow(hero);
    });
    const { show } = await openGame(film);
    expect((await show(3)).places).toEqual(["22,2,-2", "22,2,-2", "23.8,2,-3.8"]);
  });

  it("a step of an orbit gives the camera a position", async () => {
    let followHero = (): void => {};
    const film = filmWith({}, (camera, hero) => {
      camera.orbit({ target: { x: 20, y: 2, z: -5 }, radius: 5, speed: 0, elevation: 0 });
      followHero = () => camera.follow(hero);
    });
    const { show } = await openGame(film);
    expect((await show(1)).places).toEqual(["20,2,0"]);
    followHero();
    expect((await show(3)).places).toEqual(["20,2,0", "22,2,-2", "23.8,2,-3.8"]);
  });
});

it("with no position and nothing to follow, the camera stays at the origin", async () => {
  const { show } = await openGame(filmWith({}, () => {}));
  expect((await show(3)).places).toEqual(thrice("0,0,0"));
});
