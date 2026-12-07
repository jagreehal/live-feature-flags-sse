import autoAntiSlop from 'auto-anti-slop';
import { defineConfig } from 'oxlint';

export default defineConfig({
  ...autoAntiSlop,
  plugins: [...autoAntiSlop.plugins, 'react', 'jsx-a11y'],
  ignorePatterns: [...autoAntiSlop.ignorePatterns, 'src/routeTree.gen.ts', 'dist/**', '.repro/**'],
  jsPlugins: [...(autoAntiSlop.jsPlugins ?? []), 'eslint-plugin-playwright', '@shadcn/lint'],
  overrides: [
    ...autoAntiSlop.overrides,
    {
      files: ['e2e/**'],
      rules: {
        'playwright/missing-playwright-await': 'error',
        'playwright/no-networkidle': 'off',
        'playwright/prefer-web-first-assertions': 'error',
      },
    },
    // shadcn/ui components as the CLI writes them, so `shadcn add --diff` stays clean.
    {
      files: ['src/components/ui/**'],
      rules: {
        'typescript/explicit-module-boundary-types': 'off',
        'import/consistent-type-specifier-style': 'off',
      },
    },
    // Pages compose shadcn/ui components; the components own their look (@shadcn/lint).
    {
      files: ['src/routes/**'],
      rules: {
        'shadcn/no-restyle': ['error', { allow: ['layout'] }],
        'shadcn/no-raw-colors': 'error',
        'shadcn/no-arbitrary-values': 'error',
        'shadcn/no-inline-styles': 'error',
        'shadcn/no-unknown-classes': 'error',
        'shadcn/require-static-classes': 'error',
      },
    },
    // Server code: `Entitlements.use` is Effect's, not a React hook.
    { files: ['src/routes/api/**', 'src/server/**'], rules: { 'react/rules-of-hooks': 'off' } },
  ],
  rules: {
    ...autoAntiSlop.rules,
    'react/rules-of-hooks': 'error',
    'react/exhaustive-deps': 'error',
    // The token CLI prints the token on purpose.
    'no-console': 'off',
  },
});
