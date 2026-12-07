import { Effect, Layer, PubSub, Schedule, Stream } from 'effect';
import { Keyv, KeyvMemoryAdapter } from 'keyv';
import type { Snapshot } from '../catalog.ts';
import { FlagCache, FlagChanges } from '../ports.ts';
import type { FlagChange } from '../ports.ts';

/** Adapter: a Keyv on its default in-memory store. Pass `new Keyv(new KeyvRedis(url))` to share it between instances. */
export const keyvCache = (
  keyv: Keyv<Snapshot> = new Keyv<Snapshot>({ namespace: 'flags' }),
  sweepEveryMs = 60_000,
): Layer.Layer<FlagCache> =>
  Layer.effect(
    FlagCache,
    Effect.gen(function* () {
      // The memory store only drops an expired entry when it is read, and a snapshot under an old epoch never is
      // again. Iterating drops every expired entry. Redis expires keys itself.
      if (keyv.store instanceof KeyvMemoryAdapter) {
        const sweep = async () => {
          for await (const _entry of keyv.iterator()) {
            // Passing an expired entry is what deletes it.
          }
        };

        yield* Effect.promise(sweep).pipe(Effect.repeat(Schedule.spaced(sweepEveryMs)), Effect.forkScoped);
      }

      return keyv;
    }),
  );

/**
 * Adapter: changes heard in this process only. shortcut: one instance only; with more, put Redis pub/sub behind this
 * port so a flush on one instance reaches the others' in-flight reads and their SSE clients.
 */
export const memoryChanges: Layer.Layer<FlagChanges> = Layer.effect(
  FlagChanges,
  Effect.gen(function* () {
    const hub = yield* PubSub.unbounded<FlagChange>();

    return {
      publish: (change: FlagChange) => PubSub.publish(hub, change).pipe(Effect.asVoid),
      subscribe: PubSub.subscribe(hub).pipe(Effect.map(Stream.fromSubscription)),
    };
  }),
);
