import { afterEach, describe, expect, it } from "vitest";
import type { GwenEngine } from "@gwenjs/core";
import { advanceFrames, bootEngine, cameraOn, stopEngines, viewOf } from "./support/cameras.js";

afterEach(stopEngines);

const STILL = { move: 0, pitch: 0, yaw: 0, roll: 0 };

/** Largest distance from the rest pose the pushed view reaches over `frames` steps. */
async function peaks(engine: GwenEngine, frames: number) {
  const peak = { ...STILL };
  for (let frame = 0; frame < frames; frame += 1) {
    await advanceFrames(engine, 1);
    const { position, rotation } = viewOf(engine);
    peak.move = Math.max(peak.move, Math.hypot(position.x, position.y, position.z));
    peak.pitch = Math.max(peak.pitch, Math.abs(rotation.x));
    peak.yaw = Math.max(peak.yaw, Math.abs(rotation.y));
    peak.roll = Math.max(peak.roll, Math.abs(rotation.z));
  }
  return peak;
}

/** Largest turn of a peak, on any axis. */
function angleOf(peak: typeof STILL): number {
  return Math.max(peak.pitch, peak.yaw, peak.roll);
}

describe("camera3D shake", () => {
  it("shake(1) turns the rendered view by at most 0.03 rad on every axis and leaves its position unchanged", async () => {
    const engine = await bootEngine();
    const camera = cameraOn(engine);

    camera.shake(1);
    const peak = await peaks(engine, 10);

    // The noise is a fixed function of the frame count and the trauma: the same peaks every run.
    expect(peak.move).toBe(0);
    for (const axis of [peak.pitch, peak.yaw, peak.roll]) {
      expect(axis).toBeGreaterThan(0.01);
      expect(axis).toBeLessThanOrEqual(0.03);
    }
  });

  it("shake(1) on an orthographic camera moves the view and does not turn it", async () => {
    const engine = await bootEngine();
    const camera = cameraOn(engine, { projection: { type: "orthographic" } });

    camera.shake(1);
    const peak = await peaks(engine, 10);

    // Orthographic default: 20 on each of x and y (zoom 1), every angle 0.
    expect(peak.move).toBeGreaterThan(20);
    expect(peak.move).toBeLessThanOrEqual(20 * Math.SQRT2);
    expect(peak.pitch).toBe(0);
    expect(peak.yaw).toBe(0);
    expect(peak.roll).toBe(0);
  });

  it("shake(1, { maxAngle: { yaw: 0.2 } }) turns the view about yaw only", async () => {
    const engine = await bootEngine();
    const camera = cameraOn(engine);

    camera.shake(1, { maxAngle: { yaw: 0.2 } });
    const peak = await peaks(engine, 10);

    expect(peak.yaw).toBeGreaterThan(0.1);
    expect(peak.yaw).toBeLessThanOrEqual(0.2);
    expect(peak.pitch).toBe(0);
    expect(peak.roll).toBe(0);
  });

  it("shake(1, { maxAngle: 10 }) throws CAMERA:INVALID_SHAKE_OPTIONS: the angle is in radians", async () => {
    const engine = await bootEngine();
    const camera = cameraOn(engine);

    expect(() => camera.shake(1, { maxAngle: 10 })).toThrow(
      expect.objectContaining({
        code: "CAMERA:INVALID_SHAKE_OPTIONS",
        message: expect.stringContaining('shake: "maxAngle" must be a finite number from 0 to PI'),
      }),
    );
    // The throwing call stored nothing: the view stays still.
    expect(await peaks(engine, 5)).toEqual(STILL);

    // PI is the largest angle: accepted, and the view turns past the default.
    camera.shake(1, { maxAngle: Math.PI });
    expect(angleOf(await peaks(engine, 10))).toBeGreaterThan(0.03);
  });

  it("shake(1, { maxOffset: 2 }) moves the view by at most 2 world units", async () => {
    const engine = await bootEngine();
    const camera = cameraOn(engine);

    camera.shake(1, { maxOffset: 2 });
    const peak = await peaks(engine, 10);

    expect(peak.move).toBeGreaterThan(0.5);
    expect(peak.move).toBeLessThanOrEqual(2 * Math.SQRT2);
  });

  it("shake(0.5) lasts 0.5 s: the default decay is 1 per second", async () => {
    const engine = await bootEngine();
    const camera = cameraOn(engine);

    camera.shake(0.5, { maxAngle: 0.2 });
    // Frames 21 to 29: 0.35 s to 0.48 s, the shake still runs. A decay of 2 would end it at 0.25 s.
    await advanceFrames(engine, 20);
    const during = await peaks(engine, 9);
    // 31 frames in all: just past 0.5 s.
    await advanceFrames(engine, 2);
    const after = await peaks(engine, 5);

    expect(angleOf(during)).toBeGreaterThan(0);
    expect(after).toEqual(STILL);
  });

  it("a second shake without options keeps the angle of the first", async () => {
    const engine = await bootEngine();
    const camera = cameraOn(engine);

    camera.shake(0.1, { maxAngle: 0.2 });
    camera.shake(0.9);
    const peak = await peaks(engine, 10);

    expect(angleOf(peak)).toBeGreaterThan(0.1);
  });

  it("shake(1, { maxAngle: 0 }) leaves the view still", async () => {
    const still = await bootEngine();
    cameraOn(still).shake(1, { maxAngle: 0 });
    expect(await peaks(still, 10)).toEqual(STILL);

    // The same zero angle with a move: the shake runs, the rotation stays still.
    const moving = await bootEngine();
    cameraOn(moving).shake(1, { maxAngle: 0, maxOffset: 1 });
    const peak = await peaks(moving, 10);
    expect(peak.move).toBeGreaterThan(0.25);
    expect(angleOf(peak)).toBe(0);
  });
});
