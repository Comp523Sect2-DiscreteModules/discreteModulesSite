-- Base-layer schema for the Discrete Math Review App.
-- Kept intentionally simple: this models "definite" requirements only
-- (modules, lessons, and the users table that maps Onyens to roles).
-- Practice quizzes live in Google Forms; a module just stores the link to its
-- form.

-- Legacy: the app used to keep native quiz questions in this table. It is no
-- longer created, but it is still dropped here so re-running this script on a
-- database that has it doesn't fail on its foreign key to `modules`.
DROP TABLE IF EXISTS quiz_questions;
DROP TABLE IF EXISTS lesson_attachments;
DROP TABLE IF EXISTS lessons;
DROP TABLE IF EXISTS modules;
DROP TABLE IF EXISTS users;

-- One row per person who can use the app, identified by their UNC Onyen (the
-- `uid` the Shibboleth proxy forwards). Rows are created on first sign-in as
-- 'student'; only a super admin can change a role. Deactivating (active =
-- false) blocks someone. Deleting removes their row, which blanks any audit
-- column pointing at them, and they start over as a student if they return.
CREATE TABLE users (
  id SERIAL PRIMARY KEY,
  onyen TEXT NOT NULL UNIQUE
    CHECK (onyen = lower(onyen) AND onyen ~ '^[a-z0-9]{1,32}$'),
  role TEXT NOT NULL DEFAULT 'student'
    CHECK (role IN ('student', 'admin', 'super_admin')),
  active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_login_at TIMESTAMPTZ,
  -- Who last changed this person's role, and when.
  role_changed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  role_changed_at TIMESTAMPTZ
);

CREATE TABLE modules (
  id SERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  published BOOLEAN NOT NULL DEFAULT true,
  order_index INTEGER NOT NULL DEFAULT 0,
  -- Embeddable Google Form URL for this module's practice quiz (NULL = no
  -- quiz yet). Validated and normalized by backend/src/quizFormUrl.js.
  quiz_form_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE lessons (
  id SERIAL PRIMARY KEY,
  module_id INTEGER NOT NULL REFERENCES modules(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  -- Lesson body is Markdown with inline/display LaTeX (\( \) and \[ \] or $ $ / $$ $$),
  -- rendered client-side with MathJax per the spec.
  content_md TEXT NOT NULL DEFAULT '',
  video_url TEXT,
  -- The order students see this lesson's parts in: a permutation of
  -- 'video', 'text' and 'documents'. NULL (never reordered) means that order.
  section_order TEXT[],
  order_index INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
