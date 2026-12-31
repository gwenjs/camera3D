import { describe, it, expect, afterEach, vi } from "vitest";
import { createEngine } from "@gwenjs/core/node";
import type { GwenEngine } from "#gwen/core";
import { unpackEntityId } from "@gwenjs/schema";
import { RenderHostPlugin } from "@gwenjs/renderer-core";
import { Camera, CameraCorePlugin, CameraShake, setCameraViewport } from "@gwenjs/camera-core";
import { CameraViewportNotFoundError, CameraEmptyPathError } from "@gwenjs/camera-core";
import { LookAtTarget, OrbitBehavior } from "../src/components.js";
import { createCamera3DHandle } from "../src/camera3d-handle.js";
import { Camera3DPlugin } from "../src/plugin.js";
import type { Camera3DHandle } from "../src/types.js";
import { installTargets, targetAt } from "./support/cameras.js";
import { there } from "./support/there.js";

/** The NULL reference of a `Types.entity` field: both lanes at 4294967295. */
const NULL_ENTITY = { index: 4294967295, generation: 4294967295 };

const engines: GwenEngine[] = [];

afterEach(async () => {
    while (engines.length > 0) await engines.pop()?.stop();
});

async function setup() {
    const engine = await createEngine({ maxEntities: 100 });
    engines.push(engine);
    await engine.use(RenderHostPlugin());
    await engine.use(CameraCorePlugin());
    await engine.use(Camera3DPlugin());
    await installTargets(engine);

    const camId = engine.createEntity();
    engine.addComponent(camId, Camera, {
        active: 1, priority: 0, projectionType: 1,
        x: 0, y: 0, z: 0, rotX: 0, rotY: 0, rotZ: 0,
        zoom: 1, fov: Math.PI / 3, near: 0.1, far: 1000,
    });
    setCameraViewport(engine, camId, "main");

    const log = engine.logger.child("camera3d:test");
    const handle = createCamera3DHandle(camId, engine, log);
    return { engine, camId, handle, log };
}

describe("createCamera3DHandle", () => {
    it("setFov() updates Camera.fov", async () => {
        const { engine, camId, handle } = await setup();
        handle.setFov(Math.PI / 4);
        expect(engine.getComponent(camId, Camera)?.fov).toBeCloseTo(Math.PI / 4);
    });

    it("setRotation() updates Camera.rotX/Y/Z", async () => {
        const { engine, camId, handle } = await setup();
        handle.setRotation(0.1, 0.2, 0.3);
        expect(engine.getComponent(camId, Camera)?.rotX).toBeCloseTo(0.1);
        expect(engine.getComponent(camId, Camera)?.rotY).toBeCloseTo(0.2);
        expect(engine.getComponent(camId, Camera)?.rotZ).toBeCloseTo(0.3);
    });

    it("orbit() adds OrbitBehavior component", async () => {
        const { engine, camId, handle } = await setup();
        handle.orbit({ target: { x: 5, y: 0, z: 0 }, radius: 10, speed: 1, elevation: 0.3 });
        expect(engine.getComponent(camId, OrbitBehavior)?.radius).toBeCloseTo(10);
        expect(engine.getComponent(camId, OrbitBehavior)?.targetX).toBeCloseTo(5);
    });

    it("lookAt(Vec3) adds LookAtTarget with the NULL entity reference and fixed position", async () => {
        const { engine, camId, handle } = await setup();
        handle.lookAt({ x: 10, y: 0, z: 0 });
        expect(engine.getComponent(camId, LookAtTarget)?.entityId).toEqual(NULL_ENTITY);
        expect(engine.getComponent(camId, LookAtTarget)?.fixedX).toBeCloseTo(10);
    });

    it("lookAt(Vec3) after lookAt(entityId) resets the target to the NULL reference", async () => {
        const { engine, camId, handle } = await setup();
        const targetId = targetAt(engine, { x: 5, y: 0, z: 0 });
        handle.lookAt(targetId);
        handle.lookAt({ x: 10, y: 0, z: 0 });
        expect(engine.getComponent(camId, LookAtTarget)?.entityId).toEqual(NULL_ENTITY);
    });

    it("lookAt(entityId) adds LookAtTarget with the entity reference of the target", async () => {
        const { engine, camId, handle } = await setup();
        const targetId = targetAt(engine, { x: 5, y: 0, z: 0 });
        handle.lookAt(targetId);
        expect(engine.getComponent(camId, LookAtTarget)?.entityId).toEqual(unpackEntityId(targetId));
    });

    it("firstPerson() adds LookAtTarget with syncRotation=1", async () => {
        const { engine, camId, handle } = await setup();
        const targetId = targetAt(engine, { x: 0, y: 0, z: 0 });
        handle.firstPerson(targetId);
        expect(engine.getComponent(camId, LookAtTarget)?.syncRotation).toBe(1);
    });

    it("firstPerson() stores the target as an entity reference with syncRotation=1", async () => {
        const { engine, camId, handle } = await setup();
        const targetId = targetAt(engine, { x: 0, y: 0, z: 0 });
        handle.firstPerson(targetId);
        expect(engine.getComponent(camId, LookAtTarget)?.entityId).toEqual(unpackEntityId(targetId));
        expect(engine.getComponent(camId, LookAtTarget)?.syncRotation).toBe(1);
    });

    it("playPath([]) throws CameraEmptyPathError", async () => {
        const { handle } = await setup();
        expect(() => handle.playPath([])).toThrow(CameraEmptyPathError);
    });

    it("setViewport() throws CameraViewportNotFoundError for unknown viewport", async () => {
        const { handle } = await setup();
        expect(() => handle.setViewport("unknown")).toThrow(CameraViewportNotFoundError);
    });

    it("activate() and deactivate() toggle Camera.active", async () => {
        const { engine, camId, handle } = await setup();
        handle.deactivate();
        expect(engine.getComponent(camId, Camera)?.active).toBe(0);
        handle.activate();
        expect(engine.getComponent(camId, Camera)?.active).toBe(1);
    });

    it("setZoom() updates Camera.zoom", async () => {
        const { engine, camId, handle } = await setup();
        handle.setZoom(2);
        expect(engine.getComponent(camId, Camera)?.zoom).toBeCloseTo(2);
    })

    it("followThirdPerson() without lookAt removes a pre-existing LookAtTarget", async () => {
        const { engine, camId, handle } = await setup();
        const targetId = targetAt(engine, { x: 0, y: 0, z: 0 });
        handle.lookAt({ x: 0, y: 0, z: 0 });
        handle.followThirdPerson(targetId);
        expect(engine.hasComponent(camId, LookAtTarget)).toBe(false);
    });

    it("shake() stores the perspective defaults of camera-core: decay 1, 0.03 rad on every axis, no move", async () => {
        const { engine, camId, handle } = await setup();
        handle.shake(0.5);
        const shake = engine.getComponent(camId, CameraShake);
        expect(shake).toMatchObject({ decay: 1, maxX: 0, maxY: 0 });
        expect(shake?.trauma).toBeCloseTo(0.5);
        expect(shake?.maxPitch).toBeCloseTo(0.03, 5);
        expect(shake?.maxYaw).toBeCloseTo(0.03, 5);
        expect(shake?.maxRoll).toBeCloseTo(0.03, 5);
    });

    it("shake() accepts custom decay, maxAngle and maxOffset opts", async () => {
        const { engine, camId, handle } = await setup();
        handle.shake(0.6, { decay: 0.4, maxAngle: { yaw: 0.2 }, maxOffset: 3 });
        const shake = engine.getComponent(camId, CameraShake);
        expect(shake).toMatchObject({ maxPitch: 0, maxRoll: 0, maxX: 3, maxY: 3 });
        expect(shake?.decay).toBeCloseTo(0.4);
        expect(shake?.maxYaw).toBeCloseTo(0.2);
    });

    it("shake() accumulates trauma on repeated calls", async () => {
        const { engine, camId, handle } = await setup();
        handle.shake(0.4);
        handle.shake(0.4);
        const shake = engine.getComponent(camId, CameraShake);
        expect(shake?.trauma).toBeCloseTo(0.8);
    });

    it("shake() clamps total trauma at 1", async () => {
        const { engine, camId, handle } = await setup();
        handle.shake(0.7);
        handle.shake(0.7);
        const shake = engine.getComponent(camId, CameraShake);
        expect(shake?.trauma).toBeCloseTo(1);
    });

    it("followThirdPerson() with lookAt as EntityId adds LookAtTarget with the entity reference", async () => {
        const { engine, camId, handle } = await setup();
        const targetId = targetAt(engine, { x: 5, y: 0, z: 0 });
        handle.followThirdPerson(targetId, { lookAt: targetId });
        expect(engine.getComponent(camId, LookAtTarget)?.entityId).toEqual(unpackEntityId(targetId));
        expect(engine.getComponent(camId, LookAtTarget)?.syncRotation).toBe(0);
    });

    it("followThirdPerson() with a Vec3 lookAt stores the NULL reference", async () => {
        const { engine, camId, handle } = await setup();
        const targetId = targetAt(engine, { x: 5, y: 0, z: 0 });
        // An entity target first, so the Vec3 branch has a target to reset.
        handle.lookAt(targetId);
        handle.followThirdPerson(targetId, { lookAt: { x: 3, y: 0, z: 0 } });
        expect(engine.getComponent(camId, LookAtTarget)?.entityId).toEqual(NULL_ENTITY);
        expect(engine.getComponent(camId, LookAtTarget)?.fixedX).toBeCloseTo(3);
    });
});

/** An orbit at the origin; `elevation` 0 keeps the camera on the XZ plane (y = 0). */
const ORBIT = { target: { x: 0, y: 0, z: 0 }, radius: 10, speed: 1, elevation: 0 };

/** The camera position the orbit frame wrote on the last advance. */
function positionOf(engine: GwenEngine, camId: ReturnType<GwenEngine["createEntity"]>) {
    const cam = there(engine.getComponent(camId, Camera), "the camera");
    return { x: cam.x, y: cam.y, z: cam.z };
}

describe("a call that changes the camera", () => {
    it.each<{ call: string; run(handle: Camera3DHandle): void; changed: object }>([
        { call: "setPosition", run: (handle) => handle.setPosition(4, 5, 6), changed: { x: 4, y: 5, z: 6 } },
        { call: "setRotation", run: (handle) => handle.setRotation(1, 2, 3), changed: { rotX: 1, rotY: 2, rotZ: 3 } },
        { call: "setFov", run: (handle) => handle.setFov(0.75), changed: { fov: 0.75 } },
        { call: "setZoom", run: (handle) => handle.setZoom(4), changed: { zoom: 4 } },
        { call: "activate", run: (handle) => handle.activate(), changed: { active: 1 } },
        { call: "deactivate", run: (handle) => handle.deactivate(), changed: { active: 0 } },
    ])("$call keeps the other fields", async ({ run, changed }) => {
        const { engine, camId, handle } = await setup();
        const before = {
            active: 0, priority: 7, projectionType: 0, x: 1, y: 2, z: 3, rotX: 0.5, rotY: 0.25, rotZ: 0.125,
            zoom: 2, fov: 1.5, near: 0.5, far: 50, noPlace: 0,
        };
        engine.addComponent(camId, Camera, before);

        run(handle);

        expect(engine.getComponent(camId, Camera)).toMatchObject({ ...before, ...changed });
    });
});

describe("orbit angle", () => {
    it("orbit({ angle: Math.PI / 2, radius: 10, elevation: 0 }) puts the camera at +X after one advance", async () => {
        const { engine, camId, handle } = await setup();
        handle.orbit({ ...ORBIT, angle: Math.PI / 2 });
        await engine.advance(1 / 60);
        const pos = positionOf(engine, camId);
        expect(pos.x).toBeCloseTo(10, 4);
        expect(pos.z).toBeCloseTo(0, 4);
    });

    it("a second orbit() call without angle keeps the current angle", async () => {
        const { engine, camId, handle } = await setup();
        handle.orbit({ ...ORBIT, angle: 1 });
        await engine.advance(1 / 60);
        handle.orbit({ ...ORBIT, radius: 5 });
        await engine.advance(1 / 60);
        const pos = positionOf(engine, camId);
        expect(pos.x).toBeCloseTo(5 * Math.sin(1), 4);
        expect(pos.z).toBeCloseTo(5 * Math.cos(1), 4);
    });

    it("a second orbit() call keeps the angle an auto-rotating camera has reached", async () => {
        const { engine, handle } = await setup();
        handle.orbit({ ...ORBIT, autoRotate: true, speed: 1 });
        for (let frame = 0; frame < 30; frame += 1) await engine.advance(1 / 60);
        handle.orbit({ ...ORBIT, autoRotate: true, speed: 1, radius: 5 });
        expect(handle.getOrbitAngle()).toBeCloseTo(0.5, 3);
    });

    it("getOrbitAngle() returns the angle the frame reached after 1 s at speed 0.5", async () => {
        const { engine, handle } = await setup();
        handle.orbit({ ...ORBIT, speed: 0.5, autoRotate: true });
        for (let frame = 0; frame < 60; frame += 1) await engine.advance(1 / 60);
        expect(handle.getOrbitAngle()).toBeCloseTo(0.5, 3);
    });

    it("setOrbitAngle(a) moves the camera on the next advance and keeps autoRotate", async () => {
        const { engine, camId, handle } = await setup();
        handle.orbit({ ...ORBIT, autoRotate: true });
        handle.setOrbitAngle(Math.PI / 2);
        await engine.advance(0.1);
        const first = positionOf(engine, camId);
        expect(first.x).toBeCloseTo(10 * Math.sin(Math.PI / 2 + 0.1), 4);
        expect(first.z).toBeCloseTo(10 * Math.cos(Math.PI / 2 + 0.1), 4);
        await engine.advance(0.1);
        const second = positionOf(engine, camId);
        expect(second.x).toBeCloseTo(10 * Math.sin(Math.PI / 2 + 0.2), 4);
        expect(second.z).toBeCloseTo(10 * Math.cos(Math.PI / 2 + 0.2), 4);
    });

    it("an explicit angle 0 is not treated as a missing angle", async () => {
        const { engine, camId, handle } = await setup();
        handle.orbit({ ...ORBIT, angle: 1 });
        await engine.advance(1 / 60);
        handle.orbit({ ...ORBIT, angle: 0 });
        expect(handle.getOrbitAngle()).toBe(0);
        await engine.advance(1 / 60);
        const pos = positionOf(engine, camId);
        expect(pos.x).toBeCloseTo(0, 4);
        expect(pos.z).toBeCloseTo(10, 4);
    });

    it("a negative angle puts the camera on the other side: orbit({ angle: -Math.PI / 2 }) puts it at -X", async () => {
        const { engine, camId, handle } = await setup();
        handle.orbit({ ...ORBIT, angle: -Math.PI / 2 });
        await engine.advance(1 / 60);
        const pos = positionOf(engine, camId);
        expect(pos.x).toBeCloseTo(-10, 4);
        expect(pos.z).toBeCloseTo(0, 4);
        expect(handle.getOrbitAngle()).toBeCloseTo(-Math.PI / 2, 4);
    });

    it("an angle above 2 PI is kept as given", async () => {
        const { engine, camId, handle } = await setup();
        handle.orbit({ ...ORBIT, angle: (5 * Math.PI) / 2 });
        await engine.advance(1 / 60);
        const pos = positionOf(engine, camId);
        expect(pos.x).toBeCloseTo(10, 3);
        expect(pos.z).toBeCloseTo(0, 3);
        expect(handle.getOrbitAngle()).toBeCloseTo((5 * Math.PI) / 2, 4);
    });

    it("getOrbitAngle() is undefined while the camera does not orbit", async () => {
        const { engine, handle } = await setup();
        expect(handle.getOrbitAngle()).toBeUndefined();
        handle.orbit(ORBIT);
        expect(handle.getOrbitAngle()).toBeCloseTo(0, 4);
        handle.follow(targetAt(engine, { x: 0, y: 0, z: 0 }));
        expect(handle.getOrbitAngle()).toBeUndefined();
        handle.orbit(ORBIT);
        handle.setPosition(1, 2, 3);
        expect(handle.getOrbitAngle()).toBeUndefined();
    });

    it("setOrbitAngle() on a camera that does not orbit logs a warning", async () => {
        const { handle, log } = await setup();
        const warn = vi.spyOn(log, "warn");
        try {
            handle.setOrbitAngle(1);
            expect(warn).toHaveBeenCalledTimes(1);
            expect(warn.mock.calls[0]?.[0]).toContain("setOrbitAngle() ignored");
        } finally {
            warn.mockRestore();
        }
    });

    it("setOrbitAngle() on a camera that does not orbit leaves the camera untouched", async () => {
        const { engine, camId, handle } = await setup();
        handle.setPosition(3, 4, 5);
        handle.setOrbitAngle(1);
        await engine.advance(1 / 60);
        expect(positionOf(engine, camId)).toEqual({ x: 3, y: 4, z: 5 });
        expect(handle.getOrbitAngle()).toBeUndefined();
        expect(engine.hasComponent(camId, OrbitBehavior)).toBe(false);
    });
});
