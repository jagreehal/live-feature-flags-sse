import { recordFeatureFlag } from 'autotel/feature-flags';
import type { FeatureFlagSink } from 'autotel/feature-flags';
import { FLAGS } from './catalog.ts';
import type { FlagKey, Snapshot } from './catalog.ts';

const FEATURES: Record<FlagKey, { title: string; about: string }> = {
  'bulk-payments': { title: 'Bulk payments', about: 'Upload a file of payments and send them in one go.' },
  'fx-transfers': { title: 'FX transfers', about: 'Send money in another currency at a locked rate.' },
  'new-dashboard': { title: 'New dashboard', about: 'The redesigned overview of balances and activity.' },
};

export type ClientScreen = Snapshot & {
  readonly features: Array<{ key: FlagKey; title: string; enabled: boolean; about: string }>;
};

/** Build the screen from one snapshot: this is where each entitlement controls behavior. */
export function screenFor(snapshot: Snapshot, sink?: FeatureFlagSink): ClientScreen {
  const features = FLAGS.map((key) => {
    const enabled = snapshot.flags[key];

    const evaluation = { key, value: enabled, provider: 'client-entitlements', contextId: snapshot.clientId };

    if (sink) {
      recordFeatureFlag(sink, evaluation);
    } else {
      recordFeatureFlag(evaluation);
    }

    return { key, title: FEATURES[key].title, enabled, about: enabled ? FEATURES[key].about : 'Not on your plan.' };
  });

  return { ...snapshot, features };
}
