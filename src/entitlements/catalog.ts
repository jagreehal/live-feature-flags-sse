/** Every flag the app knows. A snapshot always has all of them, so a missing key is never read as "off" by accident. */
export const FLAGS = ['bulk-payments', 'fx-transfers', 'new-dashboard'] as const;

export type FlagKey = (typeof FLAGS)[number];

export type Flags = Record<FlagKey, boolean>;

export const CLIENTS = ['acme', 'globex', 'initech'] as const;

/** What one client was entitled to, and when that was read. Every request for that client draws from one of these. */
export type Snapshot = {
  readonly clientId: string;
  readonly version: string;
  readonly flags: Flags;
  readonly fetchedAt: string;
};

export const isFlagKey = (key: string): key is FlagKey => FLAGS.some((flag) => flag === key);

/** Every flag, each from `on`. Spelled out so a new flag in FLAGS is a type error here until it is added. */
export const flagsFrom = (on: (key: FlagKey) => boolean): Flags => ({
  'bulk-payments': on('bulk-payments'),
  'fx-transfers': on('fx-transfers'),
  'new-dashboard': on('new-dashboard'),
});
