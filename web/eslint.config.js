import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist', 'node_modules', '.wrangler', 'worker-configuration.d.ts'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['app/**/*.{ts,tsx}'],
    languageOptions: { globals: { ...globals.browser } },
  },
  {
    files: ['app/sw.ts'],
    languageOptions: { globals: { ...globals.serviceworker } },
  },
  {
    files: ['build/**/*.ts', '*.config.{ts,js}'],
    languageOptions: { globals: { ...globals.node } },
  },
  {
    files: ['worker/**/*.ts'],
    languageOptions: { globals: { ...globals.serviceworker } },
  },
  {
    // The house rule (CLAUDE.md, web/SPEC.md §3): core decides, app draws, plays, schedules and stores. core never
    // imports from app and never touches the browser, so it runs in vitest, the Worker and the page alike.
    files: ['core/**/*.ts'],
    ignores: ['core/**/*.test.ts', 'core/**/*.testutil.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        { patterns: ['**/app/**', '../app', '**/worker/**', 'preact', 'preact/*', 'node:*'] },
      ],
      'no-restricted-globals': [
        'error',
        ...['window', 'document', 'navigator', 'self', 'location', 'localStorage', 'sessionStorage', 'indexedDB',
          'fetch', 'caches', 'performance', 'requestAnimationFrame'].map((name) => ({
          name,
          message: 'core is plain TypeScript: pass what it needs in from app/.',
        })),
      ],
    },
  },
);
