import type { ReactNode } from 'react';
import { HeadContent, Link, Outlet, Scripts, createRootRoute } from '@tanstack/react-router';
import appCss from '../styles.css?url';

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: 'utf8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      { title: 'Client feature flags' },
    ],
    links: [{ rel: 'stylesheet', href: appCss }],
  }),
  component: () => (
    <Document>
      <Outlet />
    </Document>
  ),
});

const navLink =
  'text-sm text-muted-foreground transition-colors hover:text-foreground data-[status=active]:text-foreground';

function Document({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body className="antialiased">
        <header className="border-b">
          <nav aria-label="Main" className="mx-auto flex max-w-4xl items-center gap-6 px-6 py-4">
            <span className="font-medium">Client flags</span>
            <Link to="/" className={navLink}>
              Sign in
            </Link>
            <Link to="/app" className={navLink}>
              Client screen
            </Link>
            <Link to="/admin" className={navLink}>
              Admin
            </Link>
          </nav>
        </header>
        <div className="mx-auto max-w-4xl px-6 py-10">{children}</div>
        <Scripts />
      </body>
    </html>
  );
}
