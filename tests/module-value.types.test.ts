/**
 * The camera3D module is an imported value of `modules`: `camera3d({ ... })` takes the module
 * options, typed from `Camera3dOptions`, and no top-level `camera3d` section exists in the config.
 */
import { defineConfig } from "@gwenjs/app";
import { describe, expectTypeOf, it } from "vitest";
import camera3d from "../src/module.js";

describe("camera3d as a module value", () => {
  it("camera3d({ layers }) is an entry of modules", () => {
    defineConfig({ modules: [camera3d({ layers: { main: { order: 1 } } })] });

    expectTypeOf(camera3d).parameter(0).toEqualTypeOf<
      { layers?: { main?: { order?: number } } } | undefined
    >();
  });

  it("a wrong option key or type in the call is a type error", () => {
    // @ts-expect-error `lauers` is not an option of camera3d
    camera3d({ lauers: { main: { order: 0 } } });
    // @ts-expect-error `order` is a number
    camera3d({ layers: { main: { order: "0" } } });
  });

  it("a config takes no top-level camera3d section", () => {
    // @ts-expect-error the options of camera3d go in the call, not in a config key
    defineConfig({ modules: [camera3d()], camera3d: { layers: { main: { order: 0 } } } });
  });
});
