import { defineComponent } from "#gwen/core";
import { Types } from "@gwenjs/schema";
import type { EntityId } from "@gwenjs/schema";
import type { GwenEngine } from "#gwen/core";
import {
  defineActor,
  defineActorPool,
  definePrefab,
  useActorPool,
  useEntityId,
  useTransform3D,
} from "#gwen/actor";

let poolCount = 0;

/**
 * A pool of `size` actors that hold a 3D transform and nothing else but one component row (the
 * pool marks a slot dormant only when it has a row). `acquire` places the slot at a position.
 */
export async function pooledTargets(engine: GwenEngine, size: number) {
  const name = `camera3d-test-pooled-target-${poolCount++}`;
  const Row = defineComponent({ name: `${name}-row`, schema: { value: Types.u32 } });
  const movers = new Map<EntityId, (x: number, y: number, z: number) => void>();
  const actor = defineActor(name, definePrefab([{ def: Row, defaults: { value: 1 } }]), () => {
    const transform = useTransform3D();
    movers.set(useEntityId(), (x, y, z) => transform.setPosition(x, y, z));
  });
  await engine.use(actor._plugin);
  const definition = defineActorPool(actor, { size });
  await engine.use(definition.plugin);
  const pool = engine.run(() => useActorPool(definition));
  return {
    /** Takes a slot out of the pool and places it. */
    acquire(at: { x: number; y: number; z: number }): EntityId {
      const id = pool.acquire();
      movers.get(id)?.(at.x, at.y, at.z);
      return id;
    },
    /** Gives a slot back: the pool marks it dormant when the frame ends. */
    release(id: EntityId): void {
      pool.release(id);
    },
    move(id: EntityId, at: { x: number; y: number; z: number }): void {
      movers.get(id)?.(at.x, at.y, at.z);
    },
  };
}
