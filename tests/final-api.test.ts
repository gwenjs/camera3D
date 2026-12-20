import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = new URL("..", import.meta.url).pathname;

/** The names `@gwenjs/camera-core` no longer exports from its root. */
const REMOVED = ["cameraPathStore", "cameraViewportMap", "getCameraStores"];

function files(dir: string): string[] {
  return readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? files(join(dir, entry.name)) : [join(dir, entry.name)],
  );
}

function imports(file: string): Array<{ specifier: string; names: string[] }> {
  const text = readFileSync(join(ROOT, file), "utf8");
  return [...text.matchAll(/import\s+(?:type\s+)?\{([^}]*)\}\s+from\s+["']([^"']+)["']/g)].map(
    (match) => ({
      specifier: match[2] ?? "",
      names: (match[1] ?? "").split(",").map((name) => name.trim().split(/\s+/)[0] ?? ""),
    }),
  );
}

describe("camera3d imports", () => {
  const sources = [...files("src"), ...files("tests")].filter((file) => file.endsWith(".ts"));

  it("src and tests import no */internal path and no name removed from @gwenjs/camera-core", () => {
    const offenders = sources.flatMap((file) =>
      imports(file).flatMap(({ specifier, names }) => [
        ...(specifier.startsWith("@gwenjs/") && specifier.endsWith("/internal")
          ? [`${file}: ${specifier}`]
          : []),
        ...(specifier === "@gwenjs/camera-core"
          ? names.filter((name) => REMOVED.includes(name)).map((name) => `${file}: ${name}`)
          : []),
      ]),
    );

    expect(offenders).toEqual([]);
  });

  it("the look-at loop reads its target through the camera-core target reader and keeps no TEMPORARY note for #233", () => {
    const text = readFileSync(join(ROOT, "src/camera3d-extension-system.ts"), "utf8");

    expect(text).not.toContain("TEMPORARY");
    expect(text).not.toContain("getComponent(chunk.entityId");
    expect(text).not.toContain("useComponentLookup(Camera)");
    expect(text.match(/getCameraTargetReader\(engine\)/g)?.length).toBe(1);
  });
});
