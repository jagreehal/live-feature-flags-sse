import { createCsrfMiddleware, createMiddleware, createStart } from '@tanstack/react-start';
import { createTracingServerHandler } from 'autotel-tanstack/middleware';
import { getRouter } from './router.tsx';

const requestTracing = createMiddleware().server(
  createTracingServerHandler({
    // An SSE connection stays open for as long as the page does: one span that long helps no one.
    excludePaths: ['/api/flags/stream'],
    router: getRouter(),
  }),
);

const functionTracing = createMiddleware({ type: 'function' }).server(createTracingServerHandler({ type: 'function' }));

// Server functions set the session cookie and change flags: refuse them from other sites.
const csrf = createCsrfMiddleware({ filter: (context) => context.handlerType === 'serverFn' });

export const startInstance = createStart(() => ({
  requestMiddleware: [requestTracing, csrf],
  functionMiddleware: [functionTracing],
}));
