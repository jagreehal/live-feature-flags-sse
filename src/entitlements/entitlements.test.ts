import { Deferred, Effect, Exit, Fiber, Layer, Stream } from 'effect';
import type { Scope } from 'effect';
import { describe, expect, it } from 'vitest';
import { keyvCache, memoryChanges } from './adapters/memory.ts';
import { Entitlements } from './entitlements.ts';
import { FlagSource } from './ports.ts';

/** A source that counts its reads, and can hold a read open until the test lets it go. */
function testSource() {
  const state = { reads: 0, version: 1, bulk: false };
  let gate: Deferred.Deferred<true> | undefined;
  let started: Deferred.Deferred<true> | undefined;

  const source = Layer.succeed(FlagSource, {
    name: 'test',
    read: () =>
      Effect.gen(function* () {
        state.reads += 1;

        const read = {
          version: `v${state.version}`,
          flags: { 'bulk-payments': state.bulk, 'fx-transfers': false, 'new-dashboard': false },
        };

        if (started) {
          yield* Deferred.succeed(started, true);
        }

        if (gate) {
          yield* Deferred.await(gate);
        }

        return read;
      }),
    write: (_clientId: string, _key: string, on: boolean) =>
      Effect.sync(() => {
        state.version += 1;
        state.bulk = on;
      }),
  });

  const hold = Effect.gen(function* () {
    gate = yield* Deferred.make<true>();
    started = yield* Deferred.make<true>();

    return { started, release: gate };
  });

  const layer = Entitlements.layer.pipe(Layer.provide(Layer.mergeAll(source, keyvCache(), memoryChanges)));

  return { state, hold, layer };
}

const run = <A, E>(layer: Layer.Layer<Entitlements>, program: Effect.Effect<A, E, Entitlements | Scope.Scope>) =>
  Effect.runPromise(program.pipe(Effect.provide(layer), Effect.scoped));

describe('client flag snapshots', () => {
  it('reads the source once, then answers from the cache', async () => {
    const { state, layer } = testSource();
    await run(
      layer,
      Effect.gen(function* () {
        const flags = yield* Entitlements;
        yield* flags.snapshot('acme');
        yield* flags.snapshot('acme');
      }),
    );
    expect(state.reads).toBe(1);
  });

  it('shows a change on the next read after an admin sets a flag, and tells listeners', async () => {
    const { layer } = testSource();

    const { after, heard } = await run(
      layer,
      Effect.gen(function* () {
        const flags = yield* Entitlements;
        const changes = yield* flags.subscribe;
        const listening = yield* changes.pipe(Stream.take(1), Stream.runCollect, Effect.forkChild);
        yield* flags.snapshot('acme');
        yield* flags.set('acme', 'bulk-payments', true);

        return { after: yield* flags.snapshot('acme'), heard: yield* Fiber.join(listening) };
      }),
    );

    expect(after).toMatchObject({ version: 'v2', flags: { 'bulk-payments': true } });
    expect(heard).toEqual([{ clientId: 'acme', reason: 'bulk-payments on' }]);
  });

  it('shares one read between requests that miss together', async () => {
    const { state, hold, layer } = testSource();
    await run(
      layer,
      Effect.gen(function* () {
        const flags = yield* Entitlements;
        const { started, release } = yield* hold;

        const misses = yield* Effect.all([flags.snapshot('acme'), flags.snapshot('acme'), flags.snapshot('acme')], {
          concurrency: 'unbounded',
        }).pipe(Effect.forkChild);

        yield* Deferred.await(started);
        yield* Deferred.succeed(release, true);
        yield* Fiber.join(misses);
      }),
    );
    expect(state.reads).toBe(1);
  });

  it('does not cache a read that a flush overtook', async () => {
    const { hold, layer } = testSource();

    const { during, after } = await run(
      layer,
      Effect.gen(function* () {
        const flags = yield* Entitlements;
        const { started, release } = yield* hold;
        const reading = yield* flags.snapshot('acme').pipe(Effect.forkChild);
        yield* Deferred.await(started);
        // The admin turns the flag on while that read still holds the old value.
        yield* flags.set('acme', 'bulk-payments', true);
        yield* Deferred.succeed(release, true);

        return { during: yield* Fiber.join(reading), after: yield* flags.snapshot('acme') };
      }),
    );

    expect(during.flags['bulk-payments']).toBe(false);
    expect(after).toMatchObject({ version: 'v2', flags: { 'bulk-payments': true } });
  });

  it('refuses to write to a source it does not own', async () => {
    const readOnly = Layer.succeed(FlagSource, {
      name: 'posthog',
      read: () =>
        Effect.succeed({
          version: 'x',
          flags: { 'bulk-payments': false, 'fx-transfers': false, 'new-dashboard': false },
        }),
    });

    const layer = Entitlements.layer.pipe(Layer.provide(Layer.mergeAll(readOnly, keyvCache(), memoryChanges)));
    const exit = await run(layer, Effect.exit(Entitlements.use((flags) => flags.set('acme', 'bulk-payments', true))));
    expect(Exit.isFailure(exit) && String(exit.cause)).toContain('ReadOnlySource');
  });
});
