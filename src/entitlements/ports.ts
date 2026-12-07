import { Context, Data } from 'effect';
import type { Effect, Scope, Stream } from 'effect';
import type { Keyv } from 'keyv';
import type { FlagKey, Flags, Snapshot } from './catalog.ts';

export class SourceFailed extends Data.TaggedError('SourceFailed')<{ readonly message: string }> {}

/** The cache could not be invalidated. A source change before it is made but not yet visible: flush again. */
export class CacheFailed extends Data.TaggedError('CacheFailed')<{ readonly message: string }> {}

export class ReadOnlySource extends Data.TaggedError('ReadOnlySource')<{ readonly source: string }> {}

export const sourceFailed = (cause: unknown): SourceFailed =>
  new SourceFailed({ message: cause instanceof Error ? cause.message : String(cause) });

/** Port: where the truth lives. Adapters: local, OpenFeature, PostHog. */
export class FlagSource extends Context.Service<
  FlagSource,
  {
    readonly name: string;
    readonly read: (clientId: string) => Effect.Effect<{ version: string; flags: Flags }, SourceFailed>;
    /** Only a source this app owns can be written. With PostHog, change the flag there and POST /api/admin/flush. */
    readonly write?: (clientId: string, key: FlagKey, on: boolean) => Effect.Effect<void, SourceFailed>;
  }
>()('FlagSource') {}

/** Port: where snapshots are kept. Keyv is already an adapter over stores, so the port is a Keyv: in memory by default, `new Keyv(new KeyvRedis(url))` for Redis. */
export class FlagCache extends Context.Service<FlagCache, Keyv<Snapshot>>()('FlagCache') {}

export type FlagChange = { readonly clientId: string; readonly reason: string };

/** Port: who hears that a client's flags changed. Open screens (SSE) and, with a shared bus, every other instance. */
export class FlagChanges extends Context.Service<
  FlagChanges,
  {
    readonly publish: (change: FlagChange) => Effect.Effect<void>;
    /**
     * Subscribes when it runs, not when the stream is first pulled: whatever is published after this effect
     * completes is in the stream. Lets a caller say "listening" and mean it. The subscription ends with the scope.
     */
    readonly subscribe: Effect.Effect<Stream.Stream<FlagChange>, never, Scope.Scope>;
  }
>()('FlagChanges') {}
