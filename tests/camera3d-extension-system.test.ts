// tests/camera3d-extension-system.test.ts
import { describe, it, expect, afterEach } from "vitest";
import { createEngine } from "@gwenjs/core/node";
import type { GwenEngine } from "@gwenjs/core";
import { RenderHostPlugin } from "@gwenjs/renderer-core";
import { Camera, CameraCorePlugin, CameraPath, setCameraPath, setCameraViewport } from "@gwenjs/camera-core";
import { LookAtTarget, NO_TARGET, OrbitBehavior } from "../src/components.js";
import { Camera3DPlugin } from "../src/plugin.js";
import type { CameraWaypoint } from "@gwenjs/camera-core";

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

        const angleBefore = engine.getComponent(camId, OrbitBehavior)!.angle;
        await engine.advance(1 / 60);
        const angleAfter = engine.getComponent(camId, OrbitBehavior)!.angle;
        expect(angleAfter).toBeGreaterThan(angleBefore);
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
    it("applies waypoint fov when declared", async () => {
        const engine = await setup();

        const camId = engine.createEntity();
        engine.addComponent(camId, Camera, {
            active: 1, priority: 0, projectionType: 1,
            x: 0, y: 0, z: 0, rotX: 0, rotY: 0, rotZ: 0,
            zoom: 1, fov: Math.PI / 3, near: 0.1, far: 1000,
        });
        const waypoints: CameraWaypoint[] = [
            { position: { x: 10, y: 0, z: 0 }, duration: 2, fov: Math.PI / 6 },
        ];
        setCameraPath(engine, camId, { waypoints, opts: {}, elapsed: 0 });
        engine.addComponent(camId, CameraPath, { index: 0, progress: 0 });
        setCameraViewport(engine, camId, "main");

        await engine.advance(1 / 60);

        expect(engine.getComponent(camId, Camera)?.fov).toBeCloseTo(Math.PI / 6);
    });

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
