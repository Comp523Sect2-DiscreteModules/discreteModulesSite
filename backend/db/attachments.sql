-- Documents (PDFs, and PowerPoints converted to PDF) attached to a lesson.
--
-- Safe to run repeatedly and on a database that already holds data, which is
-- why it lives apart from schema.sql (that script erases everything). The
-- server runs it on startup so existing deployments pick the table up without
-- a reset; setupDb.js runs it after schema.sql for a fresh database.
--
-- The PDF itself is stored in the database (not on disk) because the app's
-- container filesystem is thrown away on every restart.
CREATE TABLE IF NOT EXISTS lesson_attachments (
  id SERIAL PRIMARY KEY,
  lesson_id INTEGER NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
  -- Shown to students; defaults to the uploaded file's name.
  title TEXT NOT NULL,
  original_name TEXT NOT NULL,
  -- What the admin uploaded. Slides are shown with slide wording, but every
  -- row's `content` is a PDF either way.
  source_type TEXT NOT NULL CHECK (source_type IN ('pdf', 'presentation')),
  content BYTEA NOT NULL,
  size_bytes INTEGER NOT NULL,
  order_index INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS lesson_attachments_lesson_idx
  ON lesson_attachments (lesson_id);
