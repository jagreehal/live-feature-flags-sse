/** The server entry: telemetry starts before any request, so every span below exports to devtools. */
import { execSync } from 'node:child_process';
import handler, { createServerEntry } from '@tanstack/react-start/server-entry';
import { init } from 'autotel';

function gitSha(): string {
  try {
    return execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim();
  } catch {
    return 'uncommitted';
  }
}

init({
  service: 'client-flags-demo',
  version: process.env['GIT_SHA'] ?? gitSha(),
  environment: 'demo',
  // Streams to `pnpm devtools` on :4318.
  devtools: true,
  logs: true,
  // Snapshot acquisition is not a product exposure; screenFor records actual decisions.
  openFeature: false,
  sampling: 'development',
});

export default createServerEntry({ fetch: (request) => handler.fetch(request) });
