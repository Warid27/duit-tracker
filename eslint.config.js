import js from '@eslint/js'
import globals from 'globals'
import tseslint from 'typescript-eslint'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'

export default tseslint.config(
  { ignores: ['dist/', 'node_modules/', '.wrangler/', 'worker-configuration.d.ts', 'migrations/'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{ts,tsx}'],
    languageOptions: {
      globals: {
        ...globals.browser,
        ...globals.es2022,
      },
    },
    plugins: {
      'react-hooks': reactHooks,
      'react-refresh': reactRefresh,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'react-refresh/only-export-components': ['warn', { allowConstantExport: true }],
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
    },
  },
  {
    // Worker code runs on Cloudflare Workers, not Node.
    files: ['src/worker/**/*.{ts,tsx}'],
    languageOptions: { globals: {} },
  },
  {
    // Service worker (plain JS, served as-is from public/).
    files: ['public/sw.js'],
    languageOptions: { globals: { ...globals.serviceworker } },
  },
  {
    // Node-side files: config, scripts, tests.
    files: ['scripts/**/*.{ts,mts}', 'tests/**/*.ts', '*.config.ts', 'drizzle.config.ts', 'eslint.config.js'],
    languageOptions: { globals: { ...globals.node } },
  },
)
