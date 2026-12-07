import { Effect, Layer } from 'effect';
import { flagsFrom } from '../catalog.ts';
import type { FlagKey, Flags } from '../catalog.ts';
import { FlagSource } from '../ports.ts';

export type Seed = Record<string, Partial<Flags>>;

/** Adapter: an admin store this app owns, in memory. The one source the admin screen can write to. */
export const localSource = (seed: Seed, readDelayMs = 0): Layer.Layer<FlagSource> =>
  Layer.sync(FlagSource, () => {
    const rows = new Map<string, { version: number; flags: Flags }>();

    const row = (clientId: string) => {
      const found = rows.get(clientId);

      if (found) {
        return found;
      }

      const created = { version: 1, flags: flagsFrom((key) => seed[clientId]?.[key] === true) };
      rows.set(clientId, created);

      return created;
    };

    return {
      name: 'local',
      // The delay stands in for a database round trip, so the cache has something to save.
      read: (clientId: string) =>
        Effect.sleep(readDelayMs).pipe(
          Effect.map(() => {
            const { version, flags } = row(clientId);

            return { version: `v${version}`, flags: { ...flags } };
          }),
        ),
      write: (clientId: string, key: FlagKey, on: boolean) =>
        Effect.sync(() => {
          const current = row(clientId);
          rows.set(clientId, { version: current.version + 1, flags: { ...current.flags, [key]: on } });
        }),
    };
  });
