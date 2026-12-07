import { createFileRoute } from '@tanstack/react-router';
import { Effect, Stream } from 'effect';
import { Entitlements } from '../../entitlements/entitlements.ts';
import { runtime } from '../../server/runtime.server.ts';
import { sessionOf } from '../../server/session.server.ts';

const encoder = new TextEncoder();

/** GET /api/flags/stream: one SSE event each time the caller's flags change. The page refetches its snapshot on it. */
export const Route = createFileRoute('/api/flags/stream')({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const session = sessionOf(request);

        if (session?.role !== 'client') {
          return new Response('Sign in as a client', { status: 401 });
        }

        // Subscribe, then say `ready`: a change published after the page hears `ready` is in the stream. The page
        // refetches on `ready`, which covers changes made between its load and the subscription.
        const events = Stream.unwrap(
          Entitlements.use((flags) => flags.subscribe).pipe(
            Effect.map((changes) =>
              Stream.make(encoder.encode('event: ready\ndata: \n\n')).pipe(
                Stream.concat(
                  changes.pipe(
                    Stream.filter((change) => change.clientId === session.sub),
                    Stream.map((change) =>
                      encoder.encode(`event: flags\ndata: ${change.reason.replaceAll('\n', ' ')}\n\n`),
                    ),
                  ),
                ),
              ),
            ),
          ),
        );

        const body = await runtime.runPromise(Stream.toReadableStreamEffect(events));

        return new Response(body, { headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' } });
      },
    },
  },
});
