import vitals from 'eslint-config-next/core-web-vitals'
import ts from 'eslint-config-next/typescript'

// The database layer: only src/db and src/repos speak Drizzle and SQL. Everything else asks a
// repository (repos(db) from src/db/store.ts) and may import the schema for its types only.
const ON_REPOSITORIES = ['src/**/*.{ts,tsx}', 'scripts/**/*.{ts,mts}', 'local/**/*.ts']
const DATABASE_LAYER = ['src/db/**', 'src/repos/**', 'scripts/db/**', 'local/shims/db.ts', 'local/migrations.gen.ts']

const config = [
  { ignores: ['.next/**', 'node_modules/**', 'db/**', 'coverage/**', 'playwright-report/**', 'test-results/**', 'e2e/.tmp/**', 'public/sw.js', 'mobile/node_modules/**', 'mobile/ios/**', 'mobile/www/**', '.local-out/**', 'mobile/android/**/build/**', 'mobile/android/app/src/main/assets/**', 'scripts/.*'] },
  ...vitals,
  ...ts,
  {
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
    },
  },
  {
    files: ON_REPOSITORIES,
    ignores: DATABASE_LAYER,
    rules: {
      '@typescript-eslint/no-restricted-imports': [
        'error',
        {
          paths: [
            { name: 'drizzle-orm', message: 'Queries live in src/repos; call a repository instead.' },
            { name: '@/db/schema', allowTypeImports: true, message: 'Tables are for src/repos; import only types here.' },
          ],
          patterns: [
            { group: ['drizzle-orm/*'], message: 'Queries live in src/repos; call a repository instead.' },
            { group: ['**/db/schema'], allowTypeImports: true, message: 'Tables are for src/repos; import only types here.' },
          ],
        },
      ],
    },
  },
  {
    // inside the repositories, the writes PostgreSQL and MariaDB spell differently go through the dialect
    files: ['src/repos/**'],
    rules: {
      'no-restricted-syntax': [
        'error',
        { selector: "CallExpression[callee.property.name='returning']", message: 'Use dialect.insertReturning / updateReturning / deleteReturning.' },
        { selector: "CallExpression[callee.property.name=/^onConflictDo/]", message: 'Use dialect.upsert / insertOrIgnore / claim.' },
        { selector: "CallExpression[callee.property.name='onDuplicateKeyUpdate']", message: 'Use dialect.upsert.' },
      ],
    },
  },
  {
    // the page runs over plain http on a LAN too, where crypto.randomUUID does not exist (#29)
    files: ['src/app/**/*.tsx', 'src/components/**/*.tsx', 'src/lib/client/**/*.ts'],
    ignores: ['src/lib/client/uuid.ts'],
    rules: {
      'no-restricted-properties': ['error', { object: 'crypto', property: 'randomUUID', message: 'Use uuid() from @/lib/client/uuid: randomUUID is missing outside secure contexts.' }],
    },
  },
]

export default config
