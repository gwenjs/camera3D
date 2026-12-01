import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const manifest = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as {
  dependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
};

const FRAMEWORK = [
  "@gwenjs/camera-core",
  "@gwenjs/core",
  "@gwenjs/kit",
  "@gwenjs/math",
  "@gwenjs/renderer-core",
  "@gwenjs/schema",
];

describe("package.json framework ranges", () => {
  it("no @gwenjs package is a dependency", () => {
    const names = Object.keys(manifest.dependencies ?? {}).filter((name) =>
      name.startsWith("@gwenjs/"),
    );

    expect(names).toEqual([]);
  });

  it("the framework packages are peers on the alpha range, math on its own line", () => {
    expect(manifest.peerDependencies).toEqual({
      "@gwenjs/camera-core": "^1.0.0-alpha.0",
      "@gwenjs/core": "^1.0.0-alpha.0",
      "@gwenjs/kit": "^1.0.0-alpha.0",
      "@gwenjs/math": "^0.1.1",
      "@gwenjs/schema": "^0.1.1",
    });
  });

  it("every framework package is pinned to one exact version in devDependencies", () => {
    const pins = FRAMEWORK.map((name) => manifest.devDependencies?.[name]);

    expect(pins).toEqual(
      FRAMEWORK.map(() => expect.stringMatching(/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/)),
    );
    expect(new Set(pins).size).toBe(1);
  });
});
