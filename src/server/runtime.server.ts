/**
 * The one place adapters are chosen. FLAG_SOURCE picks the source; swap keyvCache's Keyv for Redis, or
 * memoryChanges for a shared bus, here and nowhere else.
 */
import { OpenFeature, TypedInMemoryProvider } from '@openfeature/server-sdk';
import { layer as autotelEffect } from 'autotel-effect';
import { Layer, ManagedRuntime } from 'effect';
import { PostHog } from 'posthog-node';
import seed from '../../flags.json' with { type: 'json' };
import { localSource } from '../entitlements/adapters/local.ts';
import type { Seed } from '../entitlements/adapters/local.ts';
import { keyvCache, memoryChanges } from '../entitlements/adapters/memory.ts';
import { openFeatureSource } from '../entitlements/adapters/openfeature.ts';
import { postHogSource } from '../entitlements/adapters/posthog.ts';
import { FLAGS } from '../entitlements/catalog.ts';
import { Entitlements } from '../entitlements/entitlements.ts';
import type { FlagSource } from '../entitlements/ports.ts';

const clients: Seed = seed;

function source(): Layer.Layer<FlagSource> {
  switch (process.env['FLAG_SOURCE']) {
    case 'posthog': {
      const key = process.env['POSTHOG_KEY'];

      if (key === undefined || key === '') {
        throw new Error('FLAG_SOURCE=posthog needs POSTHOG_KEY');
      }

      // A secret key lets posthog-node evaluate locally instead of one request per snapshot.
      return postHogSource(new PostHog(key, { secretKey: process.env['POSTHOG_SECRET_KEY'] ?? '' }));
    }

    case 'openfeature': {
      // OpenFeature's own in-memory provider over flags.json. Set a PostHog or LaunchDarkly provider here instead.
      const flags = Object.fromEntries(
        FLAGS.map((key) => [
          key,
          {
            variants: { on: true, off: false },
            defaultVariant: 'off' as const,
            disabled: false,
            contextEvaluator: (context: { targetingKey?: string }) =>
              clients[context.targetingKey ?? '']?.[key] === true ? 'on' : 'off',
          },
        ]),
      );

      // Ready as soon as it is set: an in-memory provider has nothing to connect to.
      OpenFeature.setProvider(new TypedInMemoryProvider(flags));

      return openFeatureSource(OpenFeature.getClient());
    }

    default:
      return localSource(clients, 150);
  }
}

export const runtime = ManagedRuntime.make(
  Entitlements.layer.pipe(
    Layer.provide(Layer.mergeAll(source(), keyvCache(), memoryChanges)),
    Layer.provideMerge(autotelEffect({ serviceName: 'client-flags-demo' })),
  ),
);
