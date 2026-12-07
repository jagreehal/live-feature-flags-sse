import tailwindcss from '@tailwindcss/vite';
import { tanstackStart } from '@tanstack/react-start/plugin/vite';
import viteReact from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  plugins: [tailwindcss(), tanstackStart(), viteReact()],
  // Node-only: they stay runtime imports of the server bundle.
  ssr: { external: ['autotel', 'autotel-effect', '@effect/opentelemetry', 'posthog-node'] },
});
