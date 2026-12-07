import { useEffect, useState } from 'react';
import { Link, createFileRoute, useRouter } from '@tanstack/react-router';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardAction, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { getMyFlags, signOut } from '../server/flags.ts';

export const Route = createFileRoute('/app')({ loader: async () => getMyFlags(), component: ClientScreen });

function ClientScreen() {
  const snapshot = Route.useLoaderData();
  const router = useRouter();
  const [heard, setHeard] = useState<Array<string>>([]);
  const [live, setLive] = useState(false);
  const clientId = snapshot?.clientId;

  useEffect(() => {
    if (clientId === undefined) {
      return;
    }

    // A flush for this client arrives here; the loader then fetches the new snapshot. No reload, no polling.
    const events = new EventSource('/api/flags/stream');

    // Also fires on every reconnect: refetch, since changes made while disconnected were not heard.
    events.addEventListener('ready', () => {
      setLive(true);
      void router.invalidate();
    });
    events.addEventListener('error', () => setLive(false));
    events.addEventListener('flags', (event) => {
      setHeard((earlier) => [`${new Date().toLocaleTimeString()}: ${event.data}`, ...earlier].slice(0, 5));
      void router.invalidate();
    });

    return () => events.close();
  }, [clientId, router]);

  if (!snapshot) {
    return (
      <main>
        <p className="text-muted-foreground">
          <Link to="/" className="text-foreground underline underline-offset-4">
            Sign in as a client
          </Link>{' '}
          to see their screen.
        </p>
      </main>
    );
  }

  return (
    // data-live: a done signal for tests and a hint for people, set once changes will be heard.
    <main data-live={live ? 'connected' : 'connecting'} className="flex flex-col gap-8">
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <h1 className="text-3xl font-semibold tracking-tight">{snapshot.clientId}</h1>
          <Badge variant={live ? 'secondary' : 'outline'}>{live ? 'Live' : 'Connecting'}</Badge>
        </div>
        <Button
          variant="outline"
          onClick={async () => {
            await signOut();
            await router.navigate({ to: '/' });
          }}
        >
          Sign out
        </Button>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {snapshot.features.map((feature) => (
          <section key={feature.key} aria-labelledby={feature.key}>
            <Card className="h-full">
              <CardHeader>
                <CardTitle>
                  <h2 id={feature.key} className={feature.enabled ? undefined : 'text-muted-foreground'}>
                    {feature.title}
                  </h2>
                </CardTitle>
                <CardAction>
                  <Badge variant={feature.enabled ? 'default' : 'outline'}>{feature.enabled ? 'On' : 'Off'}</Badge>
                </CardAction>
                <CardDescription>{feature.about}</CardDescription>
              </CardHeader>
            </Card>
          </section>
        ))}
      </div>
      <p className="text-sm text-muted-foreground">
        Snapshot {snapshot.version}, read at {snapshot.fetchedAt}. The same values are on this request's trace.
      </p>
      {/* Always rendered: a live region added at the moment of the change is often not announced. */}
      <div role="status">
        {heard.length > 0 && (
          // The wrapper is the live region, so the callout itself takes no role.
          <Alert role="none">
            <AlertTitle>Changed while you were here</AlertTitle>
            <AlertDescription>
              <ul className="flex flex-col gap-1">
                {heard.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </AlertDescription>
          </Alert>
        )}
      </div>
    </main>
  );
}
