import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';

import { authenticate } from './auth.js';
import authRouter from './routes/auth.js';
import modulesRouter from './routes/modules.js';
import lessonsRouter from './routes/lessons.js';
import usersRouter from './routes/users.js';
import attachmentsRouter, { MAX_UPLOAD_MB } from './routes/attachments.js';

// The Express app, built but not started. server.js listens on a port; the
// automated tests import this file directly and drive it with supertest.
const app = express();

app.use(express.json());

// Public on purpose (before authenticate) so health probes work. It reveals
// nothing, and the Shibboleth proxy still gates it from the outside.
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok' });
});

// Everything below needs a signed-in user: see auth.js.
app.use('/api', authenticate);

app.use('/api/auth', authRouter);
app.use('/api/modules', modulesRouter);
app.use('/api/lessons', lessonsRouter);
app.use('/api/users', usersRouter);
app.use('/api', attachmentsRouter);

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const distPath = path.join(__dirname, '..', '..', 'frontend', 'dist');

// Unknown API routes should return JSON 404s, not the React app
app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found.' }));

// Built frontend (JS/CSS/assets)
app.use(express.static(distPath));

// A missing hashed asset should 404, not return index.html with a 200
app.use('/assets', (_req, res) => res.sendStatus(404));

// SPA fallback: needed because you use BrowserRouter. Without it,
// refreshing on /modules/1/quiz or /admin would return "Cannot GET ...".
app.get('*', (_req, res) => res.sendFile(path.join(distPath, 'index.html')));

// Safety net: any error passed to next() (including from asyncHandler-wrapped
// routes) lands here instead of crashing the process. Logs the real error
// server-side but returns a generic message to the client.
app.use((err, _req, res, _next) => {
  // An upload over the size limit is the sender's mistake, not a crash.
  if (err.type === 'entity.too.large') {
    return res.status(413).json({
      error: `That file is too large (limit ${MAX_UPLOAD_MB} MB).`,
    });
  }
  console.error('Request failed:', err);
  res.status(500).json({
    error: 'Something went wrong on the server. Check the backend logs.',
  });
});

export default app;
