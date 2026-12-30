/** `playPath()` and `orbit()` on the same camera: the last call wins. Real engine, read in the view. */
import { CameraEmptyPathError } from "@gwenjs/camera-core";
import type { Vec3 } from "@gwenjs/math";
import type { GwenEngine } from "#gwen/core";
import { afterEach, expect, it } from "vitest";
import { advanceFrames, bootEngine, cameraOn, stopEngines, viewOf } from "./support/cameras.js";

afterEach(stopEngines);

/** 5 units around (100, 0, 0), 1 radian per second. */
const ORBIT = {
  target: { x: 100, y: 0, z: 0 },
  radius: 5,
  speed: 1,
  elevation: 0,
  autoRotate: true,
};
const END: Vec3 = { x: 10, y: 0, z: 0 };

/** Where an orbit of `ORBIT` puts the camera at `angle`. */
function onOrbit(angle: number): Vec3 {
  return near({ x: 100 + 5 * Math.sin(angle), y: 0, z: 5 * Math.cos(angle) });
}

function near({ x, y, z }: Vec3): Vec3 {
  return { x: expect.closeTo(x, 4), y: expect.closeTo(y, 4), z: expect.closeTo(z, 4) };
}

/** The place of the camera at each of the next `count` steps. */
async function places(engine: GwenEngine, count: number): Promise<Vec3[]> {
  const seen: Vec3[] = [];
  for (let step = 0; step < count; step += 1) {
    await advanceFrames(engine, 1);
    seen.push({ ...viewOf(engine).position });
  }
  return seen;
}

/** A camera that orbits, then plays a path of 4 steps from (100, 0, 5) to `END`. */
async function pathOverOrbit() {
  const engine = await bootEngine();
  const camera = cameraOn(engine);
  camera.orbit({ ...ORBIT, speed: 0 });
  expect(await places(engine, 1)).toEqual([onOrbit(0)]);
  camera.playPath([{ position: END, duration: 4 / 60, lookAt: { x: 0, y: 0, z: 0 } }]);
  return { engine, camera };
}

it("in a pause in the middle of the path, the camera keeps its place and its aim", async () => {
  const { engine } = await pathOverOrbit();
  const half = near({ x: 55, y: 0, z: 2.5 });
  expect((await places(engine, 2)).at(-1)).toEqual(half);
  const aim = { ...viewOf(engine).rotation };
  engine.time.timeScale = 0;
  expect(await places(engine, 3)).toEqual([half, half, half]);
  expect(viewOf(engine).rotation).toEqual(aim);
});

it("once the path ended, the camera stays at its end", async () => {
  const { engine } = await pathOverOrbit();
  expect((await places(engine, 7)).slice(3)).toEqual([END, END, END, END]);
});

it("a path called in the same step as orbit() starts from the place before it", async () => {
  const engine = await bootEngine();
  const camera = cameraOn(engine, { position: { x: 0, y: 50, z: 0 } });
  camera.orbit(ORBIT);
  camera.playPath([{ position: { x: 10, y: 50, z: 0 }, duration: 2 / 60 }]);
  expect(await places(engine, 2)).toEqual([
    near({ x: 5, y: 50, z: 0 }),
    near({ x: 10, y: 50, z: 0 }),
  ]);
});

it("getOrbitAngle() is undefined after playPath()", async () => {
  const { camera } = await pathOverOrbit();
  expect(camera.getOrbitAngle()).toBeUndefined();
});

it("playPath([]) throws and keeps the orbit", async () => {
  const engine = await bootEngine();
  const camera = cameraOn(engine);
  camera.orbit({ ...ORBIT, angle: 0.5 });
  expect(() => camera.playPath([])).toThrow(CameraEmptyPathError);
  expect(camera.getOrbitAngle()).toBe(0.5);
  expect(await places(engine, 1)).toEqual([onOrbit(0.5 + 1 / 60)]);
});

it("orbit() after playPath() wins, and starts at the angle 0", async () => {
  const engine = await bootEngine();
  const camera = cameraOn(engine);
  camera.orbit({ ...ORBIT, angle: 2 });
  camera.playPath([{ position: END, duration: 9 }]);
  await advanceFrames(engine, 1);
  camera.orbit(ORBIT);
  expect(camera.getOrbitAngle()).toBe(0);
  expect(await places(engine, 1)).toEqual([onOrbit(1 / 60)]);
});

it("orbit() in onComplete goes back to the orbit, at the angle that was read before", async () => {
  const engine = await bootEngine();
  const camera = cameraOn(engine);
  camera.orbit({ ...ORBIT, speed: 0, angle: 0.5 });
  const angle = camera.getOrbitAngle();
  camera.playPath([{ position: END, duration: 2 / 60 }], {
    onComplete: () => camera.orbit({ ...ORBIT, speed: 0, angle }),
  });
  expect((await places(engine, 4)).slice(1)).toEqual([END, onOrbit(0.5), onOrbit(0.5)]);
});
