import { useState } from 'react';
import { Link, createFileRoute, useRouter } from '@tanstack/react-router';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { FLAGS } from '../entitlements/catalog.ts';
import { flushClient, getAdminView, setFlag } from '../server/flags.ts';

/** The cache's life for one client. `overtaken` is the race the generation guard closes. */
const LIFECYCLE = `<script type="text/mermaid">
stateDiagram-v2
  state "flushed mid-read" as overtaken
  [*] --> empty
  empty --> loading : REQUEST
  loading --> loading : REQUEST
  loading --> cached : LOADED
  loading --> overtaken : FLUSH
  overtaken --> empty : LOADED
  cached --> cached : REQUEST
  cached --> empty : FLUSH
  cached --> empty : EXPIRE
</script>`;

const STEPS = [
  { event: 'REQUEST', note: 'The first request after sign-in misses, and reads the source once.' },
  { event: 'REQUEST', note: 'Requests that miss meanwhile wait on that same read.' },
  { event: 'FLUSH', note: 'An admin changes a flag while the read still holds the old value.' },
  { event: 'LOADED', note: 'The old value answers the request that asked for it, but is not cached.' },
  { event: 'REQUEST', note: 'So the next request reads the new value.' },
  { event: 'LOADED', note: 'Cached until the next flush, or the five-minute backstop.' },
];

// The server renders this as an attribute (a JSON string); React in the browser sets it as a property (an array).
const WALKTHROUGH = Object.assign([...STEPS], { toString: () => JSON.stringify(STEPS) });

export const Route = createFileRoute('/admin')({
  head: () => ({
    scripts: [{ type: 'module', src: 'https://cdn.jsdelivr.net/npm/autovisualizer@0.10.0/public/embed/embed.js' }],
  }),
  loader: async () => getAdminView(),
  component: Admin,
});

function Admin() {
  const view = Route.useLoaderData();
  const router = useRouter();
  const [shown, setShown] = useState<string>();

  if (!view) {
    return (
      <main>
        <p className="text-muted-foreground">
          <Link to="/" className="text-foreground underline underline-offset-4">
            Sign in as admin
          </Link>{' '}
          to change flags.
        </p>
      </main>
    );
  }

  const selected = view.clients.find((client) => client.clientId === shown);

  return (
    <main className="flex flex-col gap-8">
      <h1 className="text-3xl font-semibold tracking-tight">Admin</h1>
      {!view.writable && (
        <Alert>
          <AlertDescription>
            This source is read only: change flags there, then flush the client (or let its webhook do it).
          </AlertDescription>
        </Alert>
      )}
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Clients</h2>
          </CardTitle>
          <CardDescription>A change writes the source, then flushes that client's cached snapshot.</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex flex-col gap-4">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead scope="col">Client</TableHead>
                  {FLAGS.map((key) => (
                    <TableHead key={key} scope="col">
                      {key}
                    </TableHead>
                  ))}
                  <TableHead scope="col">Cache</TableHead>
                  <TableHead scope="col">
                    <span className="sr-only">Actions</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {view.clients.map(({ clientId, truth, cache }) => (
                  <TableRow key={clientId}>
                    <TableHead scope="row">
                      <Button
                        variant={shown === clientId ? 'secondary' : 'ghost'}
                        size="sm"
                        aria-pressed={shown === clientId}
                        onClick={() => setShown(clientId)}
                      >
                        {clientId}
                      </Button>
                    </TableHead>
                    {FLAGS.map((key) => (
                      <TableCell key={key}>
                        <Checkbox
                          aria-label={`${key} for ${clientId}`}
                          checked={truth.flags[key]}
                          disabled={!view.writable}
                          onCheckedChange={async (on) => {
                            await setFlag({ data: { clientId, key, on } });
                            await router.invalidate();
                          }}
                        />
                      </TableCell>
                    ))}
                    <TableCell>
                      <span className="text-muted-foreground">
                        {cache.state === 'cached'
                          ? // UTC from the ISO string: a locale-formatted time differs between server and browser and breaks hydration.
                            `${cache.snapshot.version}, read ${cache.snapshot.fetchedAt.slice(11, 19)} UTC`
                          : 'empty'}
                      </span>
                      {cache.state === 'cached' && cache.snapshot.version !== truth.version && (
                        <>
                          {' '}
                          <Badge variant="destructive">stale</Badge>
                        </>
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={async () => {
                          await flushClient({ data: { clientId } });
                          await router.invalidate();
                        }}
                      >
                        Flush
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <div>
              <Button variant="outline" onClick={async () => router.invalidate()}>
                Refresh
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>One client's snapshot</h2>
          </CardTitle>
          <CardDescription>
            Pick a client above to see where its cache is now, or step through the race.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <auto-visualizer
            key={shown ?? 'walkthrough'}
            {...(selected ? { state: selected.cache.state } : { walkthrough: WALKTHROUGH })}
            caption="A flush during a read: the old value answers its own request and is never cached."
            // The embed script rewrites this element before React hydrates it.
            suppressHydrationWarning
            dangerouslySetInnerHTML={{ __html: LIFECYCLE }}
          />
        </CardContent>
      </Card>
    </main>
  );
}
