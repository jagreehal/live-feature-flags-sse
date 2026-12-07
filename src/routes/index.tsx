import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { CLIENTS } from '../entitlements/catalog.ts';
import { signIn } from '../server/flags.ts';

export const Route = createFileRoute('/')({ component: Home });

function Home() {
  const navigate = useNavigate();

  const signInAs = async (who: string) => {
    const role = await signIn({ data: who });
    await navigate({ to: role === 'admin' ? '/admin' : '/app' });
  };

  return (
    <main className="flex flex-col gap-8">
      <div className="flex flex-col gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">Sign in</h1>
        <p className="max-w-2xl text-muted-foreground">
          Your session token says which client you are, and nothing about what you're entitled to. Your flags are read
          once and cached, until an admin changes one.
        </p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>A client</h2>
            </CardTitle>
            <CardDescription>See the features on this client's plan, live.</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="flex flex-wrap gap-2">
              {CLIENTS.map((client) => (
                <Button key={client} variant="outline" onClick={async () => signInAs(client)}>
                  {client}
                </Button>
              ))}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>An admin</h2>
            </CardTitle>
            <CardDescription>Turn flags on and off, and flush a client's cache.</CardDescription>
          </CardHeader>
          <CardContent>
            <Button onClick={async () => signInAs('admin')}>admin</Button>
          </CardContent>
        </Card>
      </div>
      <p className="text-sm text-muted-foreground">
        Tip: open a client in one window and admin in another (or a private window).
      </p>
    </main>
  );
}
