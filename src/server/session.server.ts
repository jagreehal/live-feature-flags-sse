import { getCookie } from '@tanstack/react-start/server';
import { verify } from '../auth/token.ts';
import type { Session } from '../auth/token.ts';

export const SESSION_COOKIE = 'session';

export const secret = (): string => {
  const configured = process.env['SESSION_SECRET'];

  if (configured !== undefined && configured !== '') {
    return configured;
  }

  if (process.env['NODE_ENV'] === 'production') {
    throw new Error('Set SESSION_SECRET');
  }

  return 'local-development-secret-not-for-production';
};

/** The caller, from the session cookie (pages) or a Bearer token (curl). */
export const sessionOf = (request?: Request): Session | undefined => {
  const bearer = request?.headers.get('authorization')?.replace(/^Bearer /, '');

  return verify(bearer ?? getCookie(SESSION_COOKIE), secret());
};
