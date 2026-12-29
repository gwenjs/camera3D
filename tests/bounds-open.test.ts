/** Bounds with an open side. Real engine, `ScreenPlugin` with a view of 400 x 300. */
import type { Vec3 } from "@gwenjs/math";
import { ScreenPlugin } from "@gwenjs/renderer-core";
import type { ScreenSizeProvider } from "@gwenjs/schema";
import { afterEach, describe, expect, it } from "vitest";
import { defineActor, definePrefab, useTransform3D } from "#gwen/actor";
import type { Box, Use3DCameraOpts } from "../src/types.js";
import { advanceFrames, bootEngine, cameraOn, stopEngines, viewOf } from "./support/cameras.js";

afterEach(stopEngines);

type Bounds = NonNullable<Use3DCameraOpts["bounds"]>;

const VIEW: ScreenSizeProvider = {
  getSize: () => ({ width: 400, height: 300 }),
  subscribe: () => () => {},
};

const Hero = defineActor(
  "OpenBoundsHero",
  definePrefab([]),
  ({ keep }: { keep: (move: (to: Vec3) => void) => void }) => {
    const transform = useTransform3D();
    keep(({ x, y, z }) => transform.setPosition(x, y, z));
  },
);

/** An engine with a view of 400 x 300, and a hero to follow. `place` is what the renderer gets. */
async function openWorld(type: "perspective" | "orthographic" = "perspective") {
  const engine = await bootEngine();
  await engine.use(ScreenPlugin({ sizeProvider: VIEW }));
  await engine.use(Hero._plugin);
  await engine.startExternal();
  let move = (_to: Vec3): void => {};
  const hero = engine.run(() => Hero._plugin.spawn({ keep: (made) => void (move = made) }));
  return {
    engine,
    hero,
    film(bounds?: Bounds) {
      const camera = cameraOn(engine, { projection: { type }, ...(bounds ? { bounds } : {}) });
      camera.follow(hero, { lerp: 1 });
      return camera;
    },
    async place(to: Vec3): Promise<Vec3> {
      move(to);
      await advanceFrames(engine, 3);
      const { x, y, z } = viewOf(engine).position;
      return { x, y, z };
    },
  };
}

const at = (x: number, y: number, z: number): Vec3 => ({ x, y, z });

/** One closed side, a hero past it, then the place that a perspective and an orthographic camera take. */
const SIDES: [string, Bounds, Vec3, Vec3, Vec3][] = [
  ["minX", { minX: 0 }, at(-5000, 300, 0), at(0, 300, 0), at(200, 300, 0)],
  ["maxX", { maxX: 1000 }, at(5000, 300, 0), at(1000, 300, 0), at(800, 300, 0)],
  ["minY", { minY: 0 }, at(500, -5000, 0), at(500, 0, 0), at(500, 150, 0)],
  ["maxY", { maxY: 600 }, at(500, 5000, 0), at(500, 600, 0), at(500, 450, 0)],
  ["minZ", { minZ: -50 }, at(500, 300, -5000), at(500, 300, -50), at(500, 300, -50)],
  ["maxZ", { maxZ: 50 }, at(500, 300, 5000), at(500, 300, 50), at(500, 300, 50)],
];

describe.each(["option", "setBounds()"])("sides, with the %s", (form) => {
  /** The camera of a world where only `bounds` is closed. */
  async function filmed(type: "perspective" | "orthographic", bounds: Bounds) {
    const { film, place } = await openWorld(type);
    if (form === "option") film(bounds);
    else film().setBounds(bounds);
    return place;
  }

  it.each(SIDES)(
    "%s alone stops a perspective camera there",
    async (side, bounds, hero, stopped) => {
      const place = await filmed("perspective", bounds);

      expect(await place(hero)).toEqual(stopped);
      for (const [other, , past] of SIDES)
        if (other !== side) expect(await place(past)).toEqual(past);
    },
  );

  it.each(SIDES)(
    "%s alone stops an orthographic camera there, on the edge of its view",
    async (side, bounds, hero, _stopped, view) => {
      const place = await filmed("orthographic", bounds);

      expect(await place(hero)).toEqual(view);
      for (const [other, , past] of SIDES)
        if (other !== side) expect(await place(past)).toEqual(past);
    },
  );

  it.each(SIDES)(
    '%s alone with holds: "center" stops the place of an orthographic camera',
    async (_side, bounds, hero, stopped) => {
      const place = await filmed("orthographic", { ...bounds, holds: "center" });

      expect(await place(hero)).toEqual(stopped);
    },
  );
});

it("the camera goes up with a hero that flies, and never goes under the floor", async () => {
  const { film, place } = await openWorld();
  film({ minY: 0 });

  const seen: number[] = [];
  for (const y of [-20, 5, 900, 5, -20]) seen.push((await place(at(0, y, 0))).y);

  expect(seen).toEqual([0, 5, 900, 5, 0]);
});

const LEVEL: Box = { x: 0, y: 0, z: -50, width: 1000, height: 600, depth: 100 };
const FAR = at(5000, 5000, 5000);

it("the option takes a box", async () => {
  const ortho = await openWorld("orthographic");
  ortho.film(LEVEL);
  expect(await ortho.place(FAR)).toEqual(at(800, 450, 50));

  const centre = await openWorld("orthographic");
  centre.film({ ...LEVEL, holds: "center" });
  expect(await centre.place(FAR)).toEqual(at(1000, 600, 50));

  const perspective = await openWorld();
  perspective.film(LEVEL);
  expect(await perspective.place(FAR)).toEqual(at(1000, 600, 50));
});

it("getCamera3dHandle() takes the option too", async () => {
  const { engine, hero, place } = await openWorld();
  const service = engine.inject("camera3d");

  const camera = service.getCamera3dHandle({ bounds: { minY: 0, maxZ: 50 } });
  camera?.follow(hero, { lerp: 1 });

  expect(await place(at(5000, -5000, 5000))).toEqual(at(5000, 0, 50));
});

describe("a second setBounds()", () => {
  const CLOSED = { minX: 0, maxX: 1000, minY: 0, maxY: 600, minZ: -50, maxZ: 50 };
  const NAMES = ["minX", "maxX", "minY", "maxY", "minZ", "maxZ"] as const;

  it.each(NAMES)("opens %s when it leaves it out", async (side) => {
    const { film, place } = await openWorld();
    const camera = film(CLOSED);
    const past = SIDES.find(([name]) => name === side)?.[2] ?? FAR;
    expect(await place(past)).not.toEqual(past);

    const { [side]: _open, ...others } = CLOSED;
    camera.setBounds(others);

    expect(await place(past)).toEqual(past);
  });

  it("sides replace a box, a box replaces sides, and null opens all", async () => {
    const { film, place } = await openWorld();
    const camera = film(LEVEL);
    expect(await place(FAR)).toEqual(at(1000, 600, 50));

    camera.setBounds({ maxZ: 50 });
    expect(await place(FAR)).toEqual(at(5000, 5000, 50));

    camera.setBounds(LEVEL);
    expect(await place(FAR)).toEqual(at(1000, 600, 50));

    camera.setBounds(null);
    expect(await place(FAR)).toEqual(FAR);
  });
});

describe("bounds with a side that is no place", () => {
  /** Boxes read from a data file: a field is missing, a text, or `Infinity`, which JSON writes `null`. */
  const noDepth: Box = JSON.parse('{ "x": 0, "y": 0, "z": -50, "width": 1000, "height": 600 }');
  const nullHeight: Box = JSON.parse(
    '{ "x": 0, "y": 0, "z": -50, "width": 1000, "height": null, "depth": 100 }',
  );
  const textX: Box = JSON.parse(
    '{ "x": "0", "y": 0, "z": -50, "width": 1000, "height": 600, "depth": 100 }',
  );

  /** The bounds, the side and the value that the error names, and the line that it gives. */
  const WRONG: [string, Bounds, string, string][] = [
    [
      "a box from -Infinity, with an infinite height",
      { ...LEVEL, y: -Infinity, height: Infinity },
      "maxY is NaN: y + height is -Infinity + Infinity.",
      "{ minX: 0, maxX: 1000, maxY: <number>, minZ: -50, maxZ: 50 }",
    ],
    [
      "a box from -Infinity, with an infinite depth",
      { ...LEVEL, z: -Infinity, depth: Infinity, holds: "center" },
      "maxZ is NaN: z + depth is -Infinity + Infinity.",
      '{ minX: 0, maxX: 1000, minY: 0, maxY: 600, maxZ: <number>, holds: "center" }',
    ],
    [
      "a box from -Infinity, with a height",
      { ...LEVEL, y: -Infinity },
      "maxY is -Infinity: y + height is -Infinity + 600.",
      "{ minX: 0, maxX: 1000, maxY: <number>, minZ: -50, maxZ: 50 }",
    ],
    [
      "a box from a number too large for the engine",
      { ...LEVEL, x: -Number.MAX_VALUE },
      `maxX is -${Number.MAX_VALUE}: x + width is -${Number.MAX_VALUE} + 1000.`,
      "{ maxX: <number>, minY: 0, maxY: 600, minZ: -50, maxZ: 50 }",
    ],
    [
      "a box with no depth",
      noDepth,
      "maxZ is NaN: z + depth is -50 + undefined.",
      "{ minX: 0, maxX: 1000, minY: 0, maxY: 600, minZ: -50, maxZ: <number> }",
    ],
    [
      "a box with a height of null",
      nullHeight,
      "maxY is 0: y + height is 0 + null.",
      "{ minX: 0, maxX: 1000, minY: 0, maxY: <number>, minZ: -50, maxZ: 50 }",
    ],
    [
      "a box with a text for x",
      textX,
      'minX is "0": x is "0".',
      "{ minX: <number>, maxX: <number>, minY: 0, maxY: 600, minZ: -50, maxZ: 50 }",
    ],
    [
      "sides with minZ NaN",
      { minY: 0, minZ: Number.NaN },
      "minZ is NaN.",
      "{ minY: 0, minZ: <number> }",
    ],
    [
      "sides with minX Infinity",
      { minX: Infinity, maxZ: 50 },
      "minX is Infinity.",
      "{ minX: <number>, maxZ: 50 }",
    ],
  ];

  const refusal = (composable: string, what: string, line: string) => ({
    code: "CAMERA3D:INVALID_BOUNDS",
    composable,
    docsUrl: "https://gwenjs.github.io/camera3D/api/errors#camera3d-invalid-bounds",
    message: expect.stringContaining(`[${composable}()] ${what}\nFix: `),
    hint: expect.stringContaining(line),
  });

  function thrown(run: () => unknown): unknown {
    try {
      run();
      return undefined;
    } catch (error) {
      return error;
    }
  }

  it.each(WRONG)("the option refuses %s, and makes no entity", async (_name, wrong, what, line) => {
    const { engine, film } = await openWorld();
    const before = engine.getStats().entityCount;

    const error = thrown(() => film(wrong));

    expect(error).toMatchObject(refusal("use3DCamera", what, `bounds: ${line}`));
    expect(engine.getStats().entityCount).toBe(before);
  });

  it.each(WRONG)(
    "setBounds() refuses %s, and keeps the bounds",
    async (_name, wrong, what, line) => {
      const { film, place } = await openWorld();
      const camera = film();
      camera.setBounds(LEVEL);

      const error = thrown(() => camera.setBounds(wrong));

      expect(error).toMatchObject(refusal("setBounds", what, `setBounds(${line})`));
      expect(await place(FAR)).toEqual(at(1000, 600, 50));
    },
  );

  it("getCamera3dHandle() refuses them too, and makes no entity", async () => {
    const { engine } = await openWorld();
    const before = engine.getStats().entityCount;

    const error = thrown(() =>
      engine.inject("camera3d").getCamera3dHandle({ bounds: { minZ: Number.NaN } }),
    );

    expect(error).toMatchObject(
      refusal("getCamera3dHandle", "minZ is NaN.", "bounds: { minZ: <number> }"),
    );
    expect(engine.getStats().entityCount).toBe(before);
  });
});
