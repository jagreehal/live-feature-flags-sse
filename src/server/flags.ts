import { screenFor } from '../entitlements/screen.ts';
import type { ClientScreen } from '../entitlements/screen.ts';
/** Server functions: the pages' whole backend. Each maps input to one Entitlements call. */
import { createServerFn } from '@tanstack/react-start';
import { deleteCookie, setCookie } from '@tanstack/react-start/server';
import { Effect } from 'effect';
import { issue } from '../auth/token.ts';
import { CLIENTS } from '../entitlements/catalog.ts';
import type { Flags } from '../entitlements/catalog.ts';
import type { CacheState } from '../entitlements/entitlements.ts';
import { Entitlements } from '../entitlements/entitlements.ts';
import { parseFlagChange, parseFlush, parseWho } from './input.ts';
import { runtime } from './runtime.server.ts';
import { secret, SESSION_COOKIE, sessionOf } from './session.server.ts';

// shortcut: no password; anyone can sign in as any client or as admin. The demo is about what happens after sign-in.
export const signIn = createServerFn({ method: 'POST' })
  .validator(parseWho)
  .handler(({ data }) => {
    // The token carries who you are, never your flags.
    const session =
      data === 'admin' ? { sub: 'admin', role: 'admin' as const } : { sub: data, role: 'client' as const };

    setCookie(SESSION_COOKIE, issue(session, secret()), {
      httpOnly: true,
      sameSite: 'strict',
      secure: process.env['NODE_ENV'] === 'production',
      path: '/',
    });

    return session.role;
  });

export const signOut = createServerFn({ method: 'POST' }).handler(() => {
  deleteCookie(SESSION_COOKIE, { path: '/' });
});

/** The signed-in client's snapshot: what this screen is drawn from. */
export const getMyFlags = createServerFn({ method: 'GET' }).handler(async (): Promise<ClientScreen | undefined> => {
  const session = sessionOf();

  if (session?.role !== 'client') {
    return undefined;
  }

  return runtime.runPromise(
    Entitlements.use((flags) =>
      flags.snapshot(session.sub).pipe(
        Effect.map((snapshot) => screenFor(snapshot)),
        Effect.withSpan('flags.screen'),
      ),
    ),
  );
});

export type AdminView = {
  writable: boolean;
  clients: Array<{ clientId: string; truth: { version: string; flags: Flags }; cache: CacheState }>;
};

const requireAdmin = () => {
  if (sessionOf()?.role !== 'admin') {
    throw new Error('Sign in as admin');
  }
};

export const getAdminView = createServerFn({ method: 'GET' }).handler(async (): Promise<AdminView | undefined> => {
  if (sessionOf()?.role !== 'admin') {
    return undefined;
  }

  return runtime.runPromise(
    Entitlements.use((flags) =>
      Effect.gen(function* () {
        // One source read per client: concurrent, so the page waits for one read, not one per client.
        const clients = yield* Effect.forEach(
          CLIENTS,
          (clientId) =>
            Effect.all({
              clientId: Effect.succeed(clientId),
              truth: flags.truth(clientId),
              cache: flags.peek(clientId),
            }),
          { concurrency: 'unbounded' },
        );

        return { writable: flags.writable, clients };
      }),
    ),
  );
});

export const setFlag = createServerFn({ method: 'POST' })
  .validator(parseFlagChange)
  .handler(async ({ data }) => {
    requireAdmin();
    await runtime.runPromise(Entitlements.use((flags) => flags.set(data.clientId, data.key, data.on)));
  });

export const flushClient = createServerFn({ method: 'POST' })
  .validator(parseFlush)
  .handler(async ({ data }) => {
    requireAdmin();
    await runtime.runPromise(Entitlements.use((flags) => flags.flush(data.clientId, 'flushed by admin')));
  });
