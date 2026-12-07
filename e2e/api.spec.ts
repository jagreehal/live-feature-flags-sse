import { Schema } from 'effect';
import { issue } from '../src/auth/token.ts';
import { expect, test } from './fixtures.ts';

const secret = 'local-development-secret-not-for-production';

const parseSnapshot = Schema.decodeUnknownSync(
  Schema.Struct({
    clientId: Schema.String,
    version: Schema.String,
    fetchedAt: Schema.String,
    flags: Schema.Record(Schema.String, Schema.Boolean),
  }),
);

const as = (who: string, role: 'client' | 'admin') => ({
  authorization: `Bearer ${issue({ sub: who, role }, secret)}`,
});

// This file owns globex (no other test changes its flags) and only flushes, so its flags never change.
test.describe('the flags API', () => {
  test('answers from the cache until a flush, then reads again', async ({ request }) => {
    const read = async () => {
      const response = await request.get('/api/flags', { headers: as('globex', 'client') });

      expect(response.status()).toBe(200);

      return parseSnapshot(await response.json());
    };

    const first = await read();
    const second = await read();

    expect(second.fetchedAt).toBe(first.fetchedAt);

    const flushed = await request.post('/api/admin/flush', {
      headers: as('admin', 'admin'),
      data: { clientId: 'globex' },
    });

    expect(flushed.status()).toBe(204);

    const third = await read();

    expect(third.fetchedAt).not.toBe(first.fetchedAt);
    expect(third.flags).toEqual(first.flags);
  });

  test('refuses callers without the right token', async ({ request }) => {
    expect((await request.get('/api/flags')).status()).toBe(401);
    expect((await request.get('/api/flags', { headers: { authorization: 'Bearer forged.token' } })).status()).toBe(401);

    const notAdmin = await request.post('/api/admin/flush', {
      headers: as('globex', 'client'),
      data: { clientId: 'globex' },
    });

    expect(notAdmin.status()).toBe(403);
  });

  test('rejects unknown clients and flags', async ({ request }) => {
    const admin = as('admin', 'admin');

    const unknownClient = await request.post('/api/admin/flags', {
      headers: admin,
      data: { clientId: 'evil', key: 'fx-transfers', on: true },
    });

    const unknownFlag = await request.post('/api/admin/flags', {
      headers: admin,
      data: { clientId: 'globex', key: 'everything', on: true },
    });

    expect(unknownClient.status()).toBe(400);
    expect(unknownFlag.status()).toBe(400);
  });
});
