/**
 * The camera3D module turns on the build feature `cameraRealClock` (owned by the camera-core
 * module) for its own calls: `use3DCamera({ clock: "real" })`. A real `gwen()` build of a temp game
 * that lists both real modules reads the flag the build defines.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "vite";
import { afterEach, describe, expect, it } from "vitest";
import { gwen } from "@gwenjs/vite";

const here = path.dirname(fileURLToPath(import.meta.url));
const CAMERA3D_MODULE = pathToFileURL(path.join(here, "../src/module.ts")).href;
// The installed camera-core module: it owns the feature and its flag.
const CORE_MODULE = pathToFileURL(
  path.join(here, "../node_modules/@gwenjs/camera-core/dist/module.js"),
).href;

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});

function write(root: string, rel: string, code: string): void {
  const file = path.join(root, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, code);
}

/** A package stub: `index.js` exports `code`, `module.mjs` re-exports the real module `module`. */
function stub(root: string, name: string, code: string, module: string): void {
  const exports = { ".": "./index.js", "./module": "./module.mjs" };
  write(
    root,
    `node_modules/${name}/package.json`,
    JSON.stringify({ name, type: "module", exports }),
  );
  write(root, `node_modules/${name}/index.js`, code);
  write(root, `node_modules/${name}/module.mjs`, `export { default } from "${module}";\n`);
}

/** A game that lists the real camera-core and camera3D modules and runs `source`. */
function game(source: string): string {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "camera3d-clock-")));
  roots.push(root);
  write(root, "package.json", `{ "name": "game", "type": "module" }`);
  write(
    root,
    "gwen.config.ts",
    `import cameraCore from "@gwenjs/camera-core/module";\n` +
    `import camera3d from "@gwenjs/camera3d/module";\n` +
    `export default { modules: [cameraCore(), camera3d()] };\n`,
  );
  stub(
    root,
    "@gwenjs/camera-core",
    "export const useCamera = (o) => o;\nexport const setCameraClock = (...a) => a;\n",
    CORE_MODULE,
  );
  // Like the real package, camera3D's own code imports `setCameraClock`: a package's code does not
  // turn on a feature its module declares rules for.
  stub(
    root,
    "@gwenjs/camera3d",
    'import { setCameraClock } from "@gwenjs/camera-core";\nexport const use3DCamera = (o) => (setCameraClock, o);\n',
    CAMERA3D_MODULE,
  );
  write(
    root,
    "src/main.ts",
    `${source}\nexport const real = typeof __GWEN_CAMERA_REAL_CLOCK__ !== "undefined" ? __GWEN_CAMERA_REAL_CLOCK__ : "unset";\n`,
  );
  return root;
}

/** Builds the game with `gwen()`: the value the game reads for the flag. */
async function realFlag(source: string): Promise<unknown> {
  const root = game(source);
  const outDir = path.join(root, "dist");
  await build({
    root,
    configFile: false,
    logLevel: "silent",
    plugins: gwen(),
    build: {
      outDir,
      minify: false,
      lib: { entry: path.join(root, "src/main.ts"), formats: ["es"], fileName: "out" },
    },
  });
  const loaded: { real?: unknown } = await import(pathToFileURL(path.join(outDir, "out.js")).href);
  return loaded.real;
}

const USE = `import { use3DCamera } from "@gwenjs/camera3d";\n`;

describe("module feature cameraRealClock, camera3D rules", { timeout: 60_000 }, () => {
  it('a game with use3DCamera({ clock: "real" }) builds with the flag on', async () => {
    expect(await realFlag(`${USE}export const c = use3DCamera({ clock: "real" });`)).toBe(true);
  });

  it.each([
    ["no clock", `${USE}export const c = use3DCamera({});`],
    ['clock "sim"', `${USE}export const c = use3DCamera({ clock: "sim" });`],
  ])("a game with use3DCamera and %s builds with the flag off", async (_name, source) => {
    expect(await realFlag(source)).toBe(false);
  });
});
