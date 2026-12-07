import { createFileRoute } from '@tanstack/react-router';
import { Effect } from 'effect';
import { Entitlements } from '../../../entitlements/entitlements.ts';
import { parseFlush } from '../../../server/input.ts';
import { runtime } from '../../../server/runtime.server.ts';
import { sessionOf } from '../../../server/session.server.ts';

/**
 * POST /api/admin/flush { clientId }: drop a client's snapshot. The hook for a source this app doesn't own: point a
 * PostHog webhook here, with an admin token, and a change made in PostHog reaches open screens.
 */
export const Route = createFileRoute('/api/admin/flush')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (sessionOf(request)?.role !== 'admin') {
          return Response.json({ error: 'Admin only' }, { status: 403 });
        }

        let clientId: string;

        try {
          ({ clientId } = parseFlush(await request.json()));
        } catch (error) {
          return Response.json({ error: error instanceof Error ? error.message : 'Bad request' }, { status: 400 });
        }

        // A 503 makes the webhook sender retry.
        return runtime.runPromise(
          Entitlements.use((flags) => flags.flush(clientId, 'flushed by webhook')).pipe(
            Effect.as(new Response(null, { status: 204 })),
            Effect.catchTag('CacheFailed', (error) =>
              Effect.succeed(Response.json({ error: error.message }, { status: 503 })),
            ),
          ),
        );
      },
    },
  },
});
