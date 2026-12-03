import 'dotenv/config';
import path from 'path';
import { existsSync, readFileSync } from 'fs';
import { fileURLToPath } from 'url';

import { pool } from './db.js';
import app, { distPath } from './app.js';
import { authMode, checkAuthConfig } from './auth.js';
import { bootstrapSuperAdmins } from './bootstrap.js';
import { waitForDb } from './waitForDb.js';

const PORT = process.env.PORT || 4000;
const dbDir = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  'db',
);

async function start() {
  // Refuse to start with broken auth settings (for example, no spoof key in
  // production) rather than serving requests that can't be trusted.
  const authProblem = checkAuthConfig();
  if (authProblem) {
    console.error(`\n--- Auth configuration error ---\n${authProblem}\n`);
    process.exit(1);
  }
  if (authMode() === 'dev') {
    console.warn(
      'AUTH_MODE=dev: Shibboleth is bypassed and everyone is signed in as ' +
        `"${process.env.DEV_ONYEN ?? 'devuser'}". Never use this in production.`,
    );
  }

  // Wait for Postgres to be reachable, but fail loudly and clearly if the
  // schema hasn't been applied, instead of letting the first request surface it.
  try {
    await waitForDb(async () => {
      await pool.query('SELECT 1 FROM modules LIMIT 1');
      await pool.query('SELECT onyen, role, active FROM users LIMIT 1');
    });
  } catch (err) {
    console.error('\n--- Database check failed on startup ---');
    console.error(err.message);
    console.error(
      'Check the PG* settings and that the database exists with an up-to-date ' +
        'schema (see the README). `npm run db:setup` creates it, but ERASES ' +
        'any existing data.\n',
    );
    process.exit(1);
  }

  // Make sure someone can manage roles: see bootstrap.js for the rules.
  const promoted = await bootstrapSuperAdmins(
    pool,
    process.env.SUPER_ADMIN_ONYENS,
  );
  if (promoted.length > 0) {
    console.log(`Created super admin(s) from SUPER_ADMIN_ONYENS: ${promoted}`);
  }

  // Databases created before quizzes moved to Google Forms lack this column,
  // which makes every module update (including the publish toggle) fail with
  // a 500. Adding it is safe to repeat, so just make sure it's there.
  try {
    await pool.query(
      'ALTER TABLE modules ADD COLUMN IF NOT EXISTS quiz_form_url TEXT',
    );
  } catch (err) {
    console.warn(
      `Could not ensure modules.quiz_form_url exists (${err.message}). ` +
        'Module updates will fail until it is added; see the README.',
    );
  }

  // Modules used to have a "slug" column (required and unique) that nothing
  // read. Databases created back then still have it, and its NOT NULL
  // constraint would make every new module fail now that we don't send one.
  try {
    await pool.query('ALTER TABLE modules DROP COLUMN IF EXISTS slug');
  } catch (err) {
    console.warn(
      `Could not drop the unused modules.slug column (${err.message}). ` +
        'Creating modules will fail until it is dropped; see the README.',
    );
  }

  // Admins can reorder a lesson's video, text and documents; this column
  // remembers the order. Databases created before that need it added.
  try {
    await pool.query(
      'ALTER TABLE lessons ADD COLUMN IF NOT EXISTS section_order TEXT[]',
    );
  } catch (err) {
    console.warn(
      `Could not ensure lessons.section_order exists (${err.message}). ` +
        'Reordering lesson sections will fail until it is added; see the README.',
    );
  }

  // Lesson documents (PDFs and slides). Like the column above, this lets a
  // database created before the feature pick it up without being reset.
  // The script only uses CREATE ... IF NOT EXISTS, so repeating it is safe.
  try {
    await pool.query(readFileSync(path.join(dbDir, 'attachments.sql'), 'utf8'));
  } catch (err) {
    console.warn(
      `Could not ensure lesson_attachments exists (${err.message}). ` +
        'Uploading documents will fail until it is added; see the README.',
    );
  }

  if (!existsSync(path.join(distPath, 'index.html'))) {
    console.warn(
      'Frontend build not found (frontend/dist). Fine in dev: use the Vite ' +
        'server on :5173. For production, run `npm run build` first.',
    );
  }

  app.listen(PORT, () => {
    console.log(`API listening on http://localhost:${PORT}`);
  });
}

start();
