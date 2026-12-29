/** What the bounds of a camera hold. Real engine, `ScreenPlugin` with a view of 400 x 300. */
import { CameraCorePlugin } from "@gwenjs/camera-core";
import { createRealEngine, startScenes } from "@gwenjs/core/testing";
import type { RealEngineHandle } from "@gwenjs/core/testing";
import { RenderHostPlugin, ScreenPlugin } from "@gwenjs/renderer-core";
import type { EntityId, ScreenSizeProvider } from "@gwenjs/schema";
import { afterEach, describe, expect, it } from "vitest";
import { defineActor, definePrefab, useActor, useTransform3D } from "#gwen/actor";
import { defineScene, onEnter } from "#gwen/scene";
import { Camera3DPlugin } from "../src/plugin.js";
import type { Box, Camera3DHandle, Use3DCameraOpts } from "../src/types.js";
import { use3DCamera } from "../src/use-3d-camera.js";

const opened: RealEngineHandle[] = [];
afterEach(async () => {
  for (const handle of opened.splice(0)) await handle.dispose();
});

const VIEW: ScreenSizeProvider = {
  getSize: () => ({ width: 400, height: 300 }),
  subscribe: () => () => {},
};

/** A level of 1000 x 600 x 20. The hero is out of its far corner, on the three axes. */
const LEVEL: Box = { x: 0, y: 0, z: 0, width: 1000, height: 600, depth: 20 };
const Hero = defineActor("BoundsHero", definePrefab([]), () => {
  useTransform3D().setPosition(1100, 700, 50);
});

/** Where a camera is that follows the hero with a lerp of 1. `limit` then sets its bounds. */
async function openLevel(
  projection: Use3DCameraOpts["projection"],
  limit: (camera: Camera3DHandle) => void,
) {
  const handle = await createRealEngine({ variant: "light", maxEntities: 64, scenes: true });
  opened.push(handle);
  const { engine } = handle;
  await engine.use(RenderHostPlugin());
  await engine.use(ScreenPlugin({ sizeProvider: VIEW }));
  await engine.use(CameraCorePlugin());
  await engine.use(Camera3DPlugin());
  await engine.use(Hero.plugin);
  const made: Camera3DHandle[] = [];
  const Level = defineScene("BoundsLevel", () => {
    const actor = useActor(Hero);
    const camera = use3DCamera(projection === undefined ? {} : { projection });
    made.push(camera);
    onEnter(() => {
      const hero: EntityId = actor.spawn();
      camera.follow(hero, { lerp: 1 });
      limit(camera);
    });
  });
  await startScenes(engine, (scenes) => scenes.register(Level), "BoundsLevel");
  await engine.startExternal();
  return {
    camera: made[0],
    async place(): Promise<number[]> {
      for (let i = 0; i < 3; i += 1) await engine.advance(1 / 60);
      const position = engine.inject("cameraManager").get("main")?.worldTransform.position;
      return position === undefined ? [] : [position.x, position.y, position.z];
    },
  };
}

// The far corner of the view is on 1000,600: 1000 - 400 / 2 and 600 - 300 / 2. The place is held on z.
const VIEW_INSIDE = [800, 450, 20];
const PLACE_INSIDE = [1000, 600, 20];

describe("the bounds of an orthographic camera hold", () => {
  it.each<[string, Box, number[]]>([
    ["the view with no holds", LEVEL, VIEW_INSIDE],
    ['the view with holds: "view"', { ...LEVEL, holds: "view" }, VIEW_INSIDE],
    ['the place with holds: "center"', { ...LEVEL, holds: "center" }, PLACE_INSIDE],
  ])("%s", async (_name, box, expected) => {
    const { place } = await openLevel({ type: "orthographic" }, (camera) => camera.setBounds(box));

    expect(await place()).toEqual(expected);
  });

  it("the view again after a setBounds() with no holds", async () => {
    const { camera, place } = await openLevel({ type: "orthographic" }, (made) =>
      made.setBounds({ ...LEVEL, holds: "center" }),
    );
    expect(await place()).toEqual(PLACE_INSIDE);

    camera?.setBounds(LEVEL);

    expect(await place()).toEqual(VIEW_INSIDE);
  });
});

it.each<[string, Box]>([
  ["no holds", LEVEL],
  ['holds: "view"', { ...LEVEL, holds: "view" }],
  ['holds: "center"', { ...LEVEL, holds: "center" }],
])("the bounds of a perspective camera hold its place, with %s", async (_name, box) => {
  const { place } = await openLevel(undefined, (camera) => camera.setBounds(box));

  expect(await place()).toEqual(PLACE_INSIDE);
});
