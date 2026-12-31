// tests/camera3d-extension-system.test.ts
import { describe, it, expect, afterEach } from "vitest";
import { createEngine } from "@gwenjs/core/node";
import type { GwenEngine } from "#gwen/core";
import { RenderHostPlugin } from "@gwenjs/renderer-core";
import { Camera, CameraCorePlugin, CameraPath, setCameraPath, setCameraViewport } from "@gwenjs/camera-core";
import { LookAtTarget, NO_TARGET, OrbitBehavior } from "../src/components.js";
import { Camera3DPlugin } from "../src/plugin.js";
import type { CameraWaypoint } from "@gwenjs/camera-core";
import { there } from "./support/there.js";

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
    return engine;
}

describe("Camera3DExtensionSystem — orbit", () => {
    it("positions camera on the orbit circle at angle=0, elevation=0", async () => {
        const engine = await setup();

        const camId = engine.createEntity();
        engine.addComponent(camId, Camera, {
            active: 1, priority: 0, projectionType: 1,
            x: 0, y: 0, z: 0, rotX: 0, rotY: 0, rotZ: 0,
            zoom: 1, fov: Math.PI / 3, near: 0.1, far: 1000,
        });
        engine.addComponent(camId, OrbitBehavior, {
            targetX: 0, targetY: 0, targetZ: 0,
            radius: 10,
            speed: 0,        // no auto-rotate
            elevation: 0,
            autoRotate: 0,
            angle: 0,        // angle = 0 → camera at (0, 0, 10) relative to target
        });
        setCameraViewport(engine, camId, "main");

        await engine.advance(1 / 60);

        // At angle=0, elevation=0: x = sin(0)*cos(0)*10 = 0, z = cos(0)*cos(0)*10 = 10
        expect(engine.getComponent(camId, Camera)?.x).toBeCloseTo(0);
        expect(engine.getComponent(camId, Camera)?.z).toBeCloseTo(10);
    });

    it("auto-rotate advances angle each frame", async () => {
        const engine = await setup();

        const camId = engine.createEntity();
        engine.addComponent(camId, Camera, {
            active: 1, priority: 0, projectionType: 1,
            x: 0, y: 0, z: 0, rotX: 0, rotY: 0, rotZ: 0,
            zoom: 1, fov: Math.PI / 3, near: 0.1, far: 1000,
        });
        engine.addComponent(camId, OrbitBehavior, {
            targetX: 0, targetY: 0, targetZ: 0,
            radius: 5,
            speed: Math.PI, // half rotation per second
            elevation: 0,
            autoRotate: 1,
            angle: 0,
        });
        setCameraViewport(engine, camId, "main");

        const angleBefore = there(engine.getComponent(camId, OrbitBehavior), "the orbit").angle;
        await engine.advance(1 / 60);
        const angleAfter = there(engine.getComponent(camId, OrbitBehavior), "the orbit").angle;
        expect(angleAfter).toBeGreaterThan(angleBefore);
    });
});

describe("Camera3DExtensionSystem — two orbits", () => {
    it("each camera turns with its own target, radius, elevation, speed and angle", async () => {
        const engine = await setup();
        const orbits = [
            { targetX: 0, targetY: 0, targetZ: 0, radius: 5, speed: 1, elevation: 0, autoRotate: 1, angle: 0 },
            { targetX: 10, targetY: 20, targetZ: 30, radius: 2, speed: 3, elevation: 0.5, autoRotate: 1, angle: 1 },
        ];
        const cameras = orbits.map((orbit) => {
            const id = engine.createEntity();
            engine.addComponent(id, Camera, { active: 1 });
            engine.addComponent(id, OrbitBehavior, orbit);
            return id;
        });

        await engine.advance(1 / 60);

        const places = cameras.map((id) => {
            const { x, y, z } = there(engine.getComponent(id, Camera), "the camera");
            return [x, y, z];
        });
        const expected = orbits.map((orbit) => {
            const angle = orbit.angle + orbit.speed / 60;
            const flat = orbit.radius * Math.cos(orbit.elevation);
            return [
                expect.closeTo(orbit.targetX + flat * Math.sin(angle), 4),
                expect.closeTo(orbit.targetY + orbit.radius * Math.sin(orbit.elevation), 4),
                expect.closeTo(orbit.targetZ + flat * Math.cos(angle), 4),
            ];
        });
        expect(places).toEqual(expected);
    });
});

describe("Camera3DExtensionSystem — look-at (fixed point)", () => {
    it("orients camera toward a fixed world point", async () => {
        const engine = await setup();

        const camId = engine.createEntity();
        engine.addComponent(camId, Camera, {
            active: 1, priority: 0, projectionType: 1,
            x: 10, y: 10, z: 0, rotX: 0, rotY: 0, rotZ: 0,
            zoom: 1, fov: Math.PI / 3, near: 0.1, far: 1000,
        });
        engine.addComponent(camId, LookAtTarget, {
            entityId: NO_TARGET,
            fixedX: 0, fixedY: 0, fixedZ: 0,
            syncRotation: 0,
        });
        setCameraViewport(engine, camId, "main");

        await engine.advance(1 / 60);

        // Camera at (10,10,0) looking at (0,0,0): direction (-1,-1,0)/sqrt(2).
        // rotY = atan2(1/sqrt(2), 0) = PI/2 and rotX = asin(-1/sqrt(2)) = -PI/4, both off the start value 0.
        const camera = engine.getComponent(camId, Camera);
        expect(camera?.rotY).toBeCloseTo(Math.PI / 2);
        expect(camera?.rotX).toBeCloseTo(-Math.PI / 4);
    });
});

describe("Camera3DExtensionSystem — path look-at", () => {
    it("orients camera toward waypoint lookAt (fixed Vec3)", async () => {
        const engine = await setup();

        const camId = engine.createEntity();
        engine.addComponent(camId, Camera, {
            active: 1, priority: 0, projectionType: 1,
            x: 10, y: 10, z: 0, rotX: 0, rotY: 0, rotZ: 0,
            zoom: 1, fov: Math.PI / 3, near: 0.1, far: 1000,
        });
        const waypoints: CameraWaypoint[] = [
            { position: { x: 10, y: 10, z: 0 }, duration: 2, lookAt: { x: 0, y: 0, z: 0 } },
        ];
        setCameraPath(engine, camId, { waypoints, opts: {}, elapsed: 0 });
        engine.addComponent(camId, CameraPath, { index: 0, progress: 0 });
        setCameraViewport(engine, camId, "main");

        await engine.advance(1 / 60);

        // Camera at (10,10,0) looking at (0,0,0): rotY = PI/2, rotX = -PI/4 (the start value is 0)
        const camera = engine.getComponent(camId, Camera);
        expect(camera?.rotY).toBeCloseTo(Math.PI / 2);
        expect(camera?.rotX).toBeCloseTo(-Math.PI / 4);
    });
});
