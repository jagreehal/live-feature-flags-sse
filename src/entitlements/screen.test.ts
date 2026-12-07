import { expect, it, vi } from 'vitest';
import { screenFor } from './screen.ts';

it('records the exact screen decisions, including off, on every cached use', () => {
  const sink = { setAttributes: vi.fn(), track: vi.fn() };

  const snapshot = {
    clientId: 'acme',
    version: 'v1',
    fetchedAt: '2026-01-01T00:00:00Z',
    flags: { 'bulk-payments': true, 'fx-transfers': false, 'new-dashboard': false },
  };

  const first = screenFor(snapshot, sink);

  const cached = screenFor(snapshot, sink);

  expect(cached).toEqual(first);
  expect(sink.track).toHaveBeenCalledTimes(6);
  expect(sink.track).toHaveBeenNthCalledWith(2, 'feature_flag.evaluation', {
    'feature_flag.key': 'fx-transfers',
    'feature_flag.result.value': false,
    'feature_flag.provider.name': 'client-entitlements',
    'feature_flag.context.id': 'acme',
  });
  expect(first.features[0]?.enabled).toBe(true);
  expect(first.features[0]?.about).toContain('Upload a file');
  expect(first.features[1]?.about).toBe('Not on your plan.');
});
