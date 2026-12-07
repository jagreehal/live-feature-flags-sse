import { Effect, Layer } from 'effect';
import type { PostHog } from 'posthog-node';
import { FLAGS, flagsFrom } from '../catalog.ts';
import { versionOf } from './version.ts';
import { FlagSource, sourceFailed } from '../ports.ts';

/**
 * Adapter: PostHog directly, one evaluation for every flag. The client is the PostHog group `client`, so flags target
 * a client, not a person. Read only: change flags in PostHog, and point a PostHog webhook at /api/admin/flush.
 */
export const postHogSource = (posthog: Pick<PostHog, 'evaluateFlags'>): Layer.Layer<FlagSource> =>
  Layer.succeed(FlagSource, {
    name: 'posthog',
    read: (clientId: string) =>
      Effect.tryPromise({
        try: async () => {
          const evaluated = await posthog.evaluateFlags(clientId, {
            groups: { client: clientId },
            flagKeys: [...FLAGS],
          });

          // The SDK turns an outage, a quota limit or a failed flag into an absent result, never a throw. Absent is not
          // "off": fail the read so it isn't cached. shortcut: without a secret key (remote evaluation), a flag
          // deactivated in PostHog is absent too; turn a flag off with a 0% rollout instead.
          const values = new Map(
            FLAGS.map((key) => [key, evaluated.getFlag(key, { sendFeatureFlagEvents: false })] as const),
          );

          const missing = FLAGS.filter((key) => values.get(key) === undefined);

          if (missing.length > 0) {
            throw new Error(`PostHog did not evaluate ${missing.join(', ')}`);
          }

          // A multivariate flag is on when it has any variant.
          const flags = flagsFrom((key) => values.get(key) !== false);

          return { version: versionOf(flags), flags };
        },
        catch: sourceFailed,
      }),
  });
