import { Context, Effect, Layer } from 'effect';
import type { Scope, Stream } from 'effect';
import type { FlagKey, Flags, Snapshot } from './catalog.ts';
import { CacheFailed, FlagCache, FlagChanges, FlagSource, ReadOnlySource } from './ports.ts';
import type { FlagChange, SourceFailed } from './ports.ts';

const epochKey = (clientId: string) => `epoch:${clientId}`;
const snapshotKey = (clientId: string, epoch: string) => `${clientId}@${epoch}`;

/** Backstop only: a flush is what makes a change visible. This bounds how long a missed flush can last. */
export const SNAPSHOT_TTL_MS = 5 * 60 * 1000;

export type CacheState = { readonly state: 'cached'; readonly snapshot: Snapshot } | { readonly state: 'empty' };

export class Entitlements extends Context.Service<
  Entitlements,
  {
    /** The client's flags: from the cache, or read once from the source and cached. */
    readonly snapshot: (clientId: string) => Effect.Effect<Snapshot, SourceFailed>;
    /** What the source says now, without touching the cache. For the admin screen. */
    readonly truth: (clientId: string) => Effect.Effect<{ version: string; flags: Flags }, SourceFailed>;
    /** What the cache holds, without loading anything. */
    readonly peek: (clientId: string) => Effect.Effect<CacheState>;
    /** Change a flag at the source, then flush. */
    readonly set: (
      clientId: string,
      key: FlagKey,
      on: boolean,
    ) => Effect.Effect<void, SourceFailed | ReadOnlySource | CacheFailed>;
    /** Move the client to a new epoch, so its snapshot is read afresh, and tell everyone listening. */
    readonly flush: (clientId: string, reason: string) => Effect.Effect<void, CacheFailed>;
    /** This instance's changes, subscribed when it runs: see FlagChanges. */
    readonly subscribe: Effect.Effect<Stream.Stream<FlagChange>, never, Scope.Scope>;
    /** Whether `set` can work: false for sources changed elsewhere (PostHog). */
    readonly writable: boolean;
  }
>()('Entitlements') {
  static readonly layer = Layer.effect(
    Entitlements,
    Effect.gen(function* () {
      const source = yield* FlagSource;
      const cache = yield* FlagCache;
      const bus = yield* FlagChanges;

      // Snapshots live under the client's current epoch, and a flush moves the epoch on. A write that started before a
      // flush lands under the old key, which no read after the flush looks up: stale entries are never found, so
      // nothing has to clean them up (the TTL drops them; see keyvCache for the in-memory store).
      // undefined: the cache can't say. Then nothing is read from or written to it.
      const epochOf = (clientId: string) =>
        Effect.tryPromise(() => cache.get<string>(epochKey(clientId))).pipe(
          Effect.map((epoch) => epoch ?? 'initial'),
          Effect.orElseSucceed(() => undefined),
        );

      // One read per client and epoch at a time: after a flush, the requests that miss together share it, and none
      // joins a read that started before the flush.
      const loading = new Map<string, Effect.Effect<Snapshot, SourceFailed>>();

      // A cache outage slows requests down; it never fails them.
      const cached = (clientId: string, epoch: string | undefined) =>
        epoch === undefined
          ? Effect.succeed(undefined)
          : Effect.tryPromise(() => cache.get(snapshotKey(clientId, epoch))).pipe(
              Effect.orElseSucceed(() => undefined),
            );

      const load = (clientId: string, epoch: string | undefined) =>
        Effect.gen(function* () {
          const read = yield* source.read(clientId);
          const snapshot: Snapshot = { clientId, ...read, fetchedAt: new Date().toISOString() };
          // Caching it anyway would be harmless (the old key is never read again); skipping saves the write.
          const stale = (yield* epochOf(clientId)) !== epoch;
          yield* Effect.annotateCurrentSpan('flags.flushed_during_read', stale);

          if (!stale && epoch !== undefined) {
            yield* Effect.tryPromise(() => cache.set(snapshotKey(clientId, epoch), snapshot, SNAPSHOT_TTL_MS)).pipe(
              Effect.ignore,
            );
          }

          return snapshot;
        }).pipe(Effect.withSpan('flags.load', { attributes: { 'client.id': clientId, 'flags.source': source.name } }));

      const shared = (clientId: string, epoch: string | undefined) =>
        Effect.gen(function* () {
          const key = snapshotKey(clientId, epoch ?? '?');
          const inFlight = loading.get(key);

          if (inFlight) {
            return yield* inFlight;
          }

          const once: Effect.Effect<Snapshot, SourceFailed> = yield* Effect.cached(
            load(clientId, epoch).pipe(Effect.ensuring(Effect.sync(() => loading.delete(key)))),
          );

          loading.set(key, once);

          return yield* once;
        });

      const snapshot = (clientId: string) =>
        Effect.gen(function* () {
          const epoch = yield* epochOf(clientId);
          const hit = yield* cached(clientId, epoch);
          const result = hit ?? (yield* shared(clientId, epoch));
          yield* Effect.annotateCurrentSpan({
            'client.id': clientId,
            'flags.cache': hit ? 'hit' : 'miss',
            'flags.version': result.version,
            'flags.fetched_at': result.fetchedAt,
            'flags.age_ms': Math.max(0, Date.now() - Date.parse(result.fetchedAt)),
          });

          return result;
        }).pipe(Effect.withSpan('flags.snapshot'));

      const flush = (clientId: string, reason: string) =>
        Effect.gen(function* () {
          // Unless the epoch moved, readers keep the old snapshot: fail rather than announce a change nobody will see.
          const moved = yield* Effect.tryPromise({
            try: () => cache.set(epochKey(clientId), crypto.randomUUID()),
            catch: (cause) =>
              new CacheFailed({
                message: `flush of ${clientId} failed (${String(cause)}): the change is not visible yet, flush again`,
              }),
          });

          if (!moved) {
            return yield* new CacheFailed({
              message: `flush of ${clientId} failed (the cache refused the write): the change is not visible yet, flush again`,
            });
          }

          yield* bus.publish({ clientId, reason });
        }).pipe(Effect.withSpan('flags.flush', { attributes: { 'client.id': clientId, 'flags.reason': reason } }));

      return {
        snapshot,
        truth: (clientId: string) => source.read(clientId),
        peek: (clientId: string) =>
          epochOf(clientId).pipe(
            Effect.flatMap((epoch) => cached(clientId, epoch)),
            Effect.map((hit): CacheState => (hit ? { state: 'cached', snapshot: hit } : { state: 'empty' })),
          ),
        set: (clientId: string, key: FlagKey, on: boolean) =>
          Effect.gen(function* () {
            if (!source.write) {
              return yield* new ReadOnlySource({ source: source.name });
            }
            // Write first, then flush: the other order lets a read slip in between and cache the old value.

            yield* source.write(clientId, key, on);
            yield* flush(clientId, `${key} ${on ? 'on' : 'off'}`);
          }).pipe(
            Effect.withSpan('flags.set', { attributes: { 'client.id': clientId, 'flags.key': key, 'flags.on': on } }),
          ),
        flush,
        subscribe: bus.subscribe,
        writable: source.write !== undefined,
      };
    }),
  );
}
