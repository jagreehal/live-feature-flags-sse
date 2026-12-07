import type { Client } from '@openfeature/server-sdk';
import { Effect, Layer } from 'effect';
import { FLAGS, flagsFrom } from '../catalog.ts';
import { versionOf } from './version.ts';
import { FlagSource, sourceFailed } from '../ports.ts';

/**
 * Adapter: any OpenFeature provider (PostHog, LaunchDarkly, flagd, ...). OpenFeature evaluates one flag at a time,
 * so a snapshot is one evaluation per key in FLAGS, all for the client as the targeting key.
 */
export const openFeatureSource = (client: Client): Layer.Layer<FlagSource> =>
  Layer.succeed(FlagSource, {
    name: 'openfeature',
    read: (clientId: string) =>
      Effect.tryPromise({
        try: async () => {
          const on = new Set<string>();

          await Promise.all(
            FLAGS.map(async (key) => {
              const { value, errorCode, errorMessage } = await client.getBooleanDetails(key, false, {
                targetingKey: clientId,
              });

              // A fallback is not the truth: fail the read rather than cache "off".
              if (errorCode !== undefined) {
                throw new Error(`${key}: ${errorCode} ${errorMessage ?? ''}`.trim());
              }

              if (value) {
                on.add(key);
              }
            }),
          );
          const flags = flagsFrom((key) => on.has(key));

          return { version: versionOf(flags), flags };
        },
        catch: sourceFailed,
      }),
  });
