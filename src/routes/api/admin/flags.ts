import { createFileRoute } from '@tanstack/react-router';
import { Effect } from 'effect';
import { Entitlements } from '../../../entitlements/entitlements.ts';
import { parseFlagChange } from '../../../server/input.ts';
import type { FlagChangeInput } from '../../../server/input.ts';
import { runtime } from '../../../server/runtime.server.ts';
import { sessionOf } from '../../../server/session.server.ts';

/** POST /api/admin/flags { clientId, key, on }: change a flag at the source, then flush. */
export const Route = createFileRoute('/api/admin/flags')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (sessionOf(request)?.role !== 'admin') {
          return Response.json({ error: 'Admin only' }, { status: 403 });
        }

        let change: FlagChangeInput;

        try {
          change = parseFlagChange(await request.json());
        } catch (error) {
          return Response.json({ error: error instanceof Error ? error.message : 'Bad request' }, { status: 400 });
        }

        return runtime.runPromise(
          Entitlements.use((flags) => flags.set(change.clientId, change.key, change.on)).pipe(
            Effect.as(new Response(null, { status: 204 })),
            Effect.catchTag('ReadOnlySource', (error) =>
              Effect.succeed(
                Response.json({ error: `${error.source} is read only: change the flag there` }, { status: 409 }),
              ),
            ),
            // Changed at the source, but not yet visible: worth retrying.
            Effect.catchTag('CacheFailed', (error) =>
              Effect.succeed(Response.json({ error: error.message }, { status: 503 })),
            ),
          ),
        );
      },
    },
  },
});
