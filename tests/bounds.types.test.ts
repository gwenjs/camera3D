/** The two forms of the bounds. `pnpm typecheck` runs these checks: Vitest does not read types. */
import type { BoundsOpts3D } from "@gwenjs/camera-core";
import { expectTypeOf, it } from "vitest";
import type { Box, Camera3DHandle, Use3DCameraOpts } from "../src/index.js";

type Bounds = NonNullable<Use3DCameraOpts["bounds"]>;

it("a box or sides compile, in the option and in setBounds()", () => {
  expectTypeOf<Box>().toExtend<Bounds>();
  expectTypeOf<BoundsOpts3D>().toExtend<Bounds>();
  expectTypeOf<BoundsOpts3D & { holds: "center" }>().toExtend<Bounds>();
  expectTypeOf<Parameters<Camera3DHandle["setBounds"]>>().toEqualTypeOf<[Bounds | null]>();
});

it("a box and sides in one object do not compile", () => {
  expectTypeOf<Box & { maxZ: number }>().not.toExtend<Bounds>();
  // @ts-expect-error a box has its six sides: `maxZ` is one too many.
  const both: Bounds = { x: 0, y: 0, z: 0, width: 9, height: 9, depth: 9, maxZ: 9 };
  // @ts-expect-error `y` belongs to a box.
  const mixed: Bounds = { minX: 0, maxX: 9, y: 0 };
  expectTypeOf([both, mixed]).toEqualTypeOf<Bounds[]>();
});
