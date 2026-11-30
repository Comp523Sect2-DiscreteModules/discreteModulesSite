import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.js'],
    // Tests never touch the developer's real database. db.js reads PGDATABASE
    // from the environment, and dotenv does not override a variable that is
    // already set, so this wins over backend/.env.
    //
    // The auth settings are pinned for the same reason: a developer's .env may
    // say AUTH_MODE=dev, and the tests must always exercise the real
    // Shibboleth path with a known spoof key.
    env: {
      PGDATABASE: process.env.PGDATABASE_TEST || 'discrete_math_review_test',
      AUTH_MODE: 'shibboleth',
      SHIB_SPOOFKEY: 'test-spoof-key-not-a-real-secret',
    },
    // The integration tests share one Postgres database, so run files one at a time.
    fileParallelism: false,
  },
});
