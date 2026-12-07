import { createFileRoute } from '@tanstack/react-router';
import { Entitlements } from '../../entitlements/entitlements.ts';
import { runtime } from '../../server/runtime.server.ts';
import { sessionOf } from '../../server/session.server.ts';

/** GET /api/flags: the caller's snapshot, for curl and other clients. */
export const Route = createFileRoute('/api/flags')({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const session = sessionOf(request);

        if (session?.role !== 'client') {
          return Response.json({ error: 'Sign in as a client' }, { status: 401 });
        }

        return Response.json(await runtime.runPromise(Entitlements.use((flags) => flags.snapshot(session.sub))));
      },
    },
  },
});
