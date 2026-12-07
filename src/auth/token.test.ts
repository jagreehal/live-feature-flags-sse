import { describe, expect, it } from 'vitest';
import { issue, verify } from './token.ts';

describe('session token', () => {
  const secret = 'test-secret';

  it('round-trips who you are', () => {
    expect(verify(issue({ sub: 'acme', role: 'client' }, secret), secret)).toEqual({ sub: 'acme', role: 'client' });
  });

  it('rejects a token someone edited to make themselves admin', () => {
    const [, signature] = issue({ sub: 'acme', role: 'client' }, secret).split('.');
    const forged = `${Buffer.from(JSON.stringify({ sub: 'acme', role: 'admin' })).toString('base64url')}.${signature}`;
    expect(verify(forged, secret)).toBeUndefined();
  });

  it('rejects a token signed with another secret, and garbage', () => {
    expect(verify(issue({ sub: 'acme', role: 'client' }, 'other'), secret)).toBeUndefined();
    expect(verify('not-a-token', secret)).toBeUndefined();
    expect(verify(undefined, secret)).toBeUndefined();
  });
});
