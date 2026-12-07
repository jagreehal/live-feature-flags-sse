import { Effect, Layer, ManagedRuntime } from 'effect';
import { Keyv } from 'keyv';
import { expect, it, vi } from 'vitest';
import { localSource } from './adapters/local.ts';
import { keyvCache, memoryChanges } from './adapters/memory.ts';
import { Entitlements } from './entitlements.ts';
import { flagsFrom } from './catalog.ts';
import type { Snapshot } from './catalog.ts';
import { OpenFeature, TypedInMemoryProvider } from '@openfeature/server-sdk';
import { openFeatureSource } from './adapters/openfeature.ts';
import { FlagSource } from './ports.ts';
import { PostHog } from 'posthog-node';
import { postHogSource } from './adapters/posthog.ts';

it('reports a PostHog outage instead of accepting an all-off snapshot', async () => {
  const fetch = vi.fn(async () => {
    throw new Error('provider unavailable');
  });

  const posthog = new PostHog('test-key', { fetch, fetchRetryCount: 0 });

  try {
    const read = Effect.runPromise(
      FlagSource.use((source) => source.read('acme')).pipe(Effect.provide(postHogSource(posthog))),
    );

    await expect(read).rejects.toThrow(/did not evaluate/);
  } finally {
    await posthog.shutdown();
  }
});

it.each(['rejected', 'false'] as const)(
  'does not acknowledge a revocation when the epoch write is %s',
  async (failure) => {
    const cache = new Keyv<Snapshot>();

    const runtime = ManagedRuntime.make(
      Entitlements.layer.pipe(
        Layer.provide(
          Layer.mergeAll(localSource({ acme: { 'bulk-payments': true } }), keyvCache(cache), memoryChanges),
        ),
      ),
    );

    try {
      await runtime.runPromise(Entitlements.use((flags) => flags.snapshot('acme')));
      // Only the invalidation fails; the next cache read succeeds with the old snapshot.
      const set = vi.spyOn(cache, 'set');

      if (failure === 'rejected') {
        set.mockRejectedValueOnce(new Error('cache write unavailable'));
      } else {
        set.mockResolvedValueOnce(false);
      }

      const revoked = runtime.runPromise(Entitlements.use((flags) => flags.set('acme', 'bulk-payments', false)));

      const acknowledged = await revoked.then(
        () => true,
        () => false,
      );

      const after = await runtime.runPromise(Entitlements.use((flags) => flags.snapshot('acme')));
      expect({ acknowledged, servesRevokedFlag: after.flags['bulk-payments'] }).not.toEqual({
        acknowledged: true,
        servesRevokedFlag: true,
      });
    } finally {
      await runtime.dispose();
    }
  },
);

it('never serves a revoked flag while an overtaken cache write awaits cleanup', async () => {
  const cache = new Keyv<Snapshot>();
  const write = cache.set.bind(cache);
  const started = Promise.withResolvers<undefined>();
  const resumeWrite = Promise.withResolvers<undefined>();
  const committed = Promise.withResolvers<undefined>();
  const finishWrite = Promise.withResolvers<undefined>();

  vi.spyOn(cache, 'set').mockImplementationOnce(async (...args) => {
    started.resolve(undefined);
    await resumeWrite.promise;
    const result = await write(...args);
    committed.resolve(undefined);
    // A remote store can commit before its response reaches the original reader.
    await finishWrite.promise;

    return result;
  });

  const runtime = ManagedRuntime.make(
    Entitlements.layer.pipe(
      Layer.provide(Layer.mergeAll(localSource({ acme: { 'bulk-payments': true } }), keyvCache(cache), memoryChanges)),
    ),
  );

  const pending = runtime.runPromise(Entitlements.use((flags) => flags.snapshot('acme')));

  try {
    await started.promise;
    await runtime.runPromise(Entitlements.use((flags) => flags.set('acme', 'bulk-payments', false)));
    resumeWrite.resolve(undefined);
    await committed.promise;
    const afterFlush = await runtime.runPromise(Entitlements.use((flags) => flags.snapshot('acme')));
    expect(afterFlush.flags['bulk-payments']).toBe(false);
  } finally {
    resumeWrite.resolve(undefined);
    finishWrite.resolve(undefined);
    await pending;
    await runtime.dispose();
  }
});

it('reports an OpenFeature evaluation error instead of caching fallback flags as truth', async () => {
  await OpenFeature.setProviderAndWait(new TypedInMemoryProvider({}));

  try {
    const read = Effect.runPromise(
      FlagSource.use((source) => source.read('acme')).pipe(Effect.provide(openFeatureSource(OpenFeature.getClient()))),
    );

    await expect(read).rejects.toThrow(/FLAG_NOT_FOUND/);
  } finally {
    await OpenFeature.close();
  }
});

it('does not restore a revoked flag when a cache write finishes after a flush', async () => {
  const cache = new Keyv<Snapshot>();
  const write = cache.set.bind(cache);
  const started = Promise.withResolvers<undefined>();
  const resumeWrite = Promise.withResolvers<undefined>();

  vi.spyOn(cache, 'set').mockImplementationOnce(async (...args) => {
    started.resolve(undefined);
    await resumeWrite.promise;

    return write(...args);
  });

  const runtime = ManagedRuntime.make(
    Entitlements.layer.pipe(
      Layer.provide(Layer.mergeAll(localSource({ acme: { 'bulk-payments': true } }), keyvCache(cache), memoryChanges)),
    ),
  );

  try {
    const pending = runtime.runPromise(Entitlements.use((flags) => flags.snapshot('acme')));
    await started.promise;
    await runtime.runPromise(Entitlements.use((flags) => flags.set('acme', 'bulk-payments', false)));
    resumeWrite.resolve(undefined);
    await pending;
    const after = await runtime.runPromise(Entitlements.use((flags) => flags.snapshot('acme')));
    expect(after.flags['bulk-payments']).toBe(false);
  } finally {
    resumeWrite.resolve(undefined);
    await runtime.dispose();
  }
});

it('does not restore a revoked flag when another instance flushes during a cache write', async () => {
  const cache = new Keyv<Snapshot>();
  const write = cache.set.bind(cache);
  let on = true;

  const source = Layer.succeed(FlagSource, {
    name: 'shared',
    read: () => Effect.sync(() => ({ version: String(on), flags: flagsFrom((key) => key === 'bulk-payments' && on) })),
    write: (_clientId: string, _key: string, value: boolean) =>
      Effect.sync(() => {
        on = value;
      }),
  });

  const started = Promise.withResolvers<undefined>();
  const resumeWrite = Promise.withResolvers<undefined>();

  vi.spyOn(cache, 'set').mockImplementationOnce(async (...args) => {
    started.resolve(undefined);
    await resumeWrite.promise;

    return write(...args);
  });

  // Separate buses: instance A never hears B's flush, as when the shared bus is late.
  const instance = () =>
    ManagedRuntime.make(
      Entitlements.layer.pipe(Layer.provide(Layer.mergeAll(source, keyvCache(cache), memoryChanges))),
    );

  const a = instance();
  const b = instance();

  try {
    const pending = a.runPromise(Entitlements.use((flags) => flags.snapshot('acme')));
    await started.promise;
    await b.runPromise(Entitlements.use((flags) => flags.set('acme', 'bulk-payments', false)));
    resumeWrite.resolve(undefined);
    await pending;
    const after = await a.runPromise(Entitlements.use((flags) => flags.snapshot('acme')));
    expect(after.flags['bulk-payments']).toBe(false);
  } finally {
    resumeWrite.resolve(undefined);
    await Promise.all([a.dispose(), b.dispose()]);
  }
});

it('fails a flush the cache refuses, instead of announcing a change readers will not see', async () => {
  const cache = new Keyv<Snapshot>();
  vi.spyOn(cache, 'set').mockResolvedValueOnce(false);

  const runtime = ManagedRuntime.make(
    Entitlements.layer.pipe(Layer.provide(Layer.mergeAll(localSource({}), keyvCache(cache), memoryChanges))),
  );

  try {
    await expect(runtime.runPromise(Entitlements.use((flags) => flags.flush('acme', 'test')))).rejects.toThrow(
      /refused/,
    );
  } finally {
    await runtime.dispose();
  }
});

it('sweeps expired snapshots from the in-memory store, which only expires entries it reads', async () => {
  const store = new Map();
  const cache = new Keyv<Snapshot>({ store });
  const runtime = ManagedRuntime.make(keyvCache(cache, 5));

  try {
    await runtime.runPromise(Effect.void);
    await cache.set('acme@old', { clientId: 'acme', version: 'v1', flags: flagsFrom(() => false), fetchedAt: '' }, 1);
    await expect.poll(() => store.size, { timeout: 500 }).toBe(0);
  } finally {
    await runtime.dispose();
  }
});
