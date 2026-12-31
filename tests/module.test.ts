import type { GwenKit } from "@gwenjs/schema";
import { describe, expect, it } from "vitest";
import camera3dModule from "../src/module.js";

describe("the camera3d module", () => {
  it("the module adds a PluginDeclaration with requires camera-core", async () => {
    const added: unknown[] = [];
    const other = () => {
      throw new Error("the module calls another method of the kit");
    };
    const kit: GwenKit = {
      addPlugin: (declaration) => added.push(declaration),
      addAutoImports: () => {},
      addVitePlugin: other,
      addSourceTransform: other,
      extendViteConfig: other,
      hook: other,
      useFeature: other,
      options: {},
    };

    await camera3dModule.setup({ layers: { main: { order: 0 } } }, kit);

    expect(added).toEqual([
      {
        src: "@gwenjs/camera3d",
        export: "Camera3DPlugin",
        name: "@gwenjs/camera3d",
        requires: { plugins: ["camera-core"], services: ["viewportManager"] },
        provides: ["camera3d"],
        options: { layers: { main: { order: 0 } } },
      },
    ]);
  });
});
