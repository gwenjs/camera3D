/** What a path of camera3D plays of its waypoints. Real engine, camera-core and camera3D. */
import { afterEach, describe, expect, it } from "vitest";
import type { GwenEngine } from "#gwen/core";
import { advanceFrames, bootEngine, cameraOn, stopEngines, viewOf } from "./support/cameras.js";

afterEach(stopEngines);

/** The fov of the pushed view of viewport `main`. */
function fovOf(engine: GwenEngine): number {
  const projection = engine.inject("cameraManager").get("main")?.projection;
  return projection?.type === "perspective" ? projection.fov : Number.NaN;
}

it("the fov goes from the one of the camera to the one of the waypoint", async () => {
  const engine = await bootEngine();
  const camera = cameraOn(engine);
  camera.setFov(1);
  camera.playPath([{ position: { x: 10, y: 0, z: 0 }, duration: 8 / 60, fov: 0.5 }]);
  await advanceFrames(engine, 4);
  expect(fovOf(engine)).toBeCloseTo(0.75, 5);
  await advanceFrames(engine, 4);
  expect(fovOf(engine)).toBeCloseTo(0.5, 5);
  await advanceFrames(engine, 2);
  expect(fovOf(engine)).toBeCloseTo(0.5, 5);
});

describe("a look-at wins over the rotation of a waypoint", () => {
  const start = { x: 0, y: 0, z: 10 };
  const rotation = { x: 0.5, y: 0.25, z: 0 };
  const origin = { x: 0, y: 0, z: 0 };

  it.each(["the lookAt of the waypoint", "lookAt() of the camera"])("%s", async (source) => {
    const engine = await bootEngine();
    const camera = cameraOn(engine, { position: start });
    const waypoint = { position: { x: 10, y: 0, z: 0 }, duration: 3 / 60, rotation };
    if (source === "lookAt() of the camera") {
      camera.lookAt(origin);
      camera.playPath([waypoint]);
    } else camera.playPath([{ ...waypoint, lookAt: origin }]);
    for (let step = 0; step < 4; step += 1) {
      await advanceFrames(engine, 1);
      const { position, rotation: seen } = viewOf(engine);
      expect(seen.x).toBeCloseTo(0, 5);
      expect(seen.y).toBeCloseTo(Math.atan2(position.x, position.z), 5);
    }
    expect(viewOf(engine).position).toEqual(waypoint.position);
  });

  it("with no look-at, the rotation of the waypoint is played", async () => {
    const engine = await bootEngine();
    cameraOn(engine, { position: start }).playPath([
      { position: start, duration: 2 / 60, rotation },
    ]);
    await advanceFrames(engine, 1);
    expect(viewOf(engine).rotation.y).toBeCloseTo(0.125, 5);
    await advanceFrames(engine, 1);
    expect(viewOf(engine).rotation.x).toBeCloseTo(0.5, 5);
  });
});
