import { describe, it, expect, afterEach } from "vitest";
import { withCleanup } from "@gwenjs/core";
import { createEngine } from "@gwenjs/core/node";
import type { EntityId, GwenEngine } from "@gwenjs/core";
import { RenderHostPlugin } from "@gwenjs/renderer-core";
import { Camera, CameraCorePlugin, getCameraViewport } from "@gwenjs/camera-core";
import { CameraViewportNotFoundError } from "@gwenjs/camera-core";
import { use3DCamera } from "../src/use-3d-camera";
import { Camera3DPlugin } from "../src/plugin";

const engines: GwenEngine[] = [];

afterEach(async () => {
    while (engines.length > 0) await engines.pop()?.stop();
});

async function makeEngine() {
    const engine = await createEngine({ maxEntities: 100 });
    engines.push(engine);
    await engine.use(RenderHostPlugin());
    engine.inject("viewportManager").set("main", { x: 0, y: 0, width: 1, height: 1 });
    await engine.use(CameraCorePlugin());
    await engine.use(Camera3DPlugin());
    return engine;
}

/** The camera entity bound to `viewport` (test-only read through the deprecated live query). */
function cameraOn(engine: GwenEngine, viewport: string): EntityId | undefined {
    return [...engine.createLiveQuery([Camera])]
        .map((entity) => entity.id)
        .find((id) => getCameraViewport(engine, id) === viewport);
}

describe("use3DCamera", () => {
    it("throws CameraViewportNotFoundError if viewport not found", async () => {
        const engine = await makeEngine();
        expect(() =>
            engine.run(() => use3DCamera({ viewport: "nonexistent" }))
        ).toThrow(CameraViewportNotFoundError);
    });

    it("creates a camera entity with perspective defaults", async () => {
        const engine = await makeEngine();
        engine.run(() => withCleanup(() => use3DCamera({ viewport: "main" })));

        // Locate the camera entity through its viewport binding
        const camId = cameraOn(engine, "main");
        expect(camId).toBeDefined();
        const cam = engine.getComponent(camId!, Camera);
        expect(cam?.projectionType).toBe(1);
        expect(cam?.active).toBe(1);
        expect(cam?.fov).toBeCloseTo(Math.PI / 3);
    });

    it("applies orthographic projection when specified", async () => {
        const engine = await makeEngine();
        engine.run(() =>
            withCleanup(() => use3DCamera({ viewport: "main", projection: { type: "orthographic", zoom: 2 } }))
        );

        const camId = cameraOn(engine, "main");
        expect(camId).toBeDefined();
        const cam = engine.getComponent(camId!, Camera);
        expect(cam?.projectionType).toBe(0);
        expect(cam?.zoom).toBeCloseTo(2);
    });

    it("returns a handle with all expected methods", async () => {
        const engine = await makeEngine();
        engine.run(() => withCleanup(() => {
            const handle = use3DCamera({ viewport: "main" });
            expect(typeof handle.follow).toBe("function");
            expect(typeof handle.setPosition).toBe("function");
            expect(typeof handle.playPath).toBe("function");
            expect(typeof handle.setBounds).toBe("function");
            expect(typeof handle.setViewport).toBe("function");
            expect(typeof handle.shake).toBe("function");
            expect(typeof handle.activate).toBe("function");
            expect(typeof handle.deactivate).toBe("function");
            expect(typeof handle.followThirdPerson).toBe("function");
            expect(typeof handle.firstPerson).toBe("function");
            expect(typeof handle.orbit).toBe("function");
            expect(typeof handle.lookAt).toBe("function");
            expect(typeof handle.setRotation).toBe("function");
            expect(typeof handle.setFov).toBe("function");
        }));
    });

    it("destroys camera entity on cleanup", async () => {
        const engine = await makeEngine();

        // withCleanup wraps the composable call and returns [result, dispose]
        // engine.run provides the engine context required by use3DCamera
        const [, dispose] = engine.run(() =>
            withCleanup(() => use3DCamera({ viewport: "main" }))
        );

        // Entity should exist after creation
        const camId = cameraOn(engine, "main");
        expect(camId).toBeDefined();
        expect(engine.getComponent(camId!, Camera)).not.toBeNull();

        // Trigger cleanup
        dispose();

        // Entity should be destroyed
        expect(engine.getComponent(camId!, Camera)).toBeFalsy();
    });
});
