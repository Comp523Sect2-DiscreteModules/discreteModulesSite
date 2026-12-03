# Discrete Math Review App — Base Layer

Base-layer scaffold for COMP 523 (Fall 2026). See the project's chat writeup
for a full walkthrough. Quickstart:

## First-time setup

```bash
# 1. Database
createdb discrete_math_review
cp backend/.env.example backend/.env   # edit if your local Postgres user/password differ

# 2. Install dependencies (root, backend, and frontend)
npm run install:all

# 3. Create tables and load sample data
npm --prefix backend run db:setup
```

## Development (one terminal)

```bash
npm run dev
```

This starts both servers with live reload. Output is prefixed `[api]` and
`[web]` so you can tell them apart. Ctrl-C stops both.

| Server          | URL                   |
| --------------- | --------------------- |
| Frontend (Vite) | http://localhost:5173 |
| API (Express)   | http://localhost:4000 |

## Production (single process)

```bash
npm run build   # builds the React app into frontend/dist
npm start       # Express serves the API and the built frontend
```

Everything is served from one Node process at http://localhost:4000 (or
whatever `PORT` is set to). Re-run `npm run build` after any frontend change.

When deploying, set `PORT` and the `PG*` variables as real environment
variables (`backend/.env` is not committed). On a host, the build command is:

```bash
npm --prefix backend ci && npm --prefix frontend ci && npm run build
```

and the start command is `npm start`.

## Sign-in and roles

There is no login page. In production the app sits behind the UNC Shibboleth
proxy (Carolina CloudApps), which sends everyone to UNC login first. The proxy
then forwards each request with the person's Onyen in the `uid` header and a
shared secret in `shib-spoof-check`. The backend (`backend/src/auth.js`):

1. rejects any request whose `shib-spoof-check` doesn't match `SHIB_SPOOFKEY`
   (so a forged `uid` is worthless),
2. looks the Onyen up in the `users` table, creating a **student** account the
   first time someone is seen, and
3. reads their role from the database on every request, so a role change takes
   effect on that person's next click.

There is no session of our own; the Shibboleth session is the only one. The
frontend learns who you are from `GET /api/auth/me`.

| Role          | Can do                                                          |
| ------------- | --------------------------------------------------------------- |
| `student`     | Everyone by default: modules, lectures, quizzes.                |
| `admin`       | Everything a student can, plus create/edit modules and lessons. |
| `super_admin` | Everything an admin can, plus manage users (**Users** page).    |

Only a super admin can change roles. They can add an Onyen with a role before
that person has ever signed in, change roles, deactivate or reactivate accounts,
and delete them. A super admin can't change or delete their own account, and the
app can never be left without an active super admin.

**Deactivate** is how to keep someone out. **Delete** only removes the account:
if that person signs in again, they get a new student account (so deleting a
deactivated account also lifts the block). Documents they uploaded stay.

### Production settings

| Variable             | Purpose                                                                                                                                                                    |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SHIB_SPOOFKEY`      | **Required.** The spoof key from the `shibboleth-token` secret. The server refuses to start without it.                                                                    |
| `SUPER_ADMIN_ONYENS` | Comma-separated Onyen(s) that become super admin **when the app has none**. After that it is ignored, so demotions stick. Set it again (and restart) to recover a lockout. |

`AUTH_MODE=dev` is refused when `NODE_ENV=production`. On OpenShift:

```bash
oc set env deployment/discrete-modules-site-git SUPER_ADMIN_ONYENS=youronyen
oc exec deployment/discrete-modules-site-git -- node backend/src/setupDb.js   # first deploy only: creates the tables (erases data)
```

### Local development

Locally there is no Shibboleth, so set `AUTH_MODE=dev` (the default in
`backend/.env.example`). Everyone is signed in as `DEV_ONYEN`, and
`SUPER_ADMIN_ONYENS=devuser` makes that account a super admin so you can try
every page. To act as someone else, run
`localStorage.setItem('dmra_dev_onyen', 'someone')` in the browser console and
reload (that person starts as a student; promote them from the Users page).

## Writing lessons

New lessons start blank. The **Lesson writing guide** at the bottom of the Admin
dashboard lists the Markdown the lesson renderer understands (headings, bold,
italic, bullet lists and LaTeX math). In the lesson editor, **Clear all** in the
formatting toolbar empties the text box after a confirmation; nothing is saved
until **Save lesson**, so **Cancel** restores the old text.

### Videos

Each lesson can show one YouTube video above its text. Paste a YouTube link (or
the embed code from Share → Embed) into the **Video** box on the lesson and
click **Save video**; **Replace video** swaps it and **Remove video** takes it
off. The server accepts only YouTube links and rewrites them to
`https://www.youtube.com/embed/<id>`, because the value is used as an iframe
`src`. Databases seeded before this change still hold the placeholder
`REPLACE_WITH_VIDEO_ID` video on the sample lesson; remove it with **Remove
video**.

## Slides and PDFs in lessons

**Prefer PDFs.** PowerPoints are supported, but they are usually much larger and
are converted on upload, which is slower and more likely to fail.

Admins can attach PDFs and PowerPoints to any lesson. Students see each one as
a slide viewer under the lesson text, with next/previous buttons, a scrubber,
arrow-key and swipe navigation, full screen, and a PDF download.

To add one, open **Admin dashboard → Edit** on a module and use **Add PDF or
PowerPoint** on the lesson (or drop files onto it). Accepted files are `.pdf`,
`.pptx`, `.ppsx` and `.ppt`. Uploads save straight away. **Preview** shows
exactly what students will see, the title can be edited in place, and the bin
removes it. Draft modules' documents stay hidden from students.

- **How it works.** Browsers can't draw PowerPoint files, so the server
  converts them to PDF with LibreOffice when they are uploaded, and everything is
  stored (in Postgres, in the `lesson_attachments` table) and shown as PDF. The
  viewer uses [pdf.js](https://mozilla.github.io/pdf.js/), which is only
  downloaded on lessons that have a document.
- **Production.** The `Dockerfile` installs LibreOffice (several hundred MB added
  to the image, and a conversion can use several hundred MB of memory while it
  runs). Conversions run one at a time. If the pod's memory limit is small, raise
  it or ask admins to upload PDFs.
- **Local development.** PDFs work out of the box. PowerPoint uploads need
  LibreOffice installed (put `soffice` on your `PATH`, or set `SOFFICE_PATH`),
  and otherwise answer "PowerPoint conversion is not available on this server".
- **Size limit.** 25 MB per file; change it with `MAX_UPLOAD_MB`. The proxy in
  front of the app may impose a lower limit of its own.
- **Order.** In the module editor, each lesson's video, text and documents can be
  dragged (or moved with the arrows) into any order, and documents can be ordered
  among themselves. Students see exactly that order. The lesson's order is stored
  in `lessons.section_order`; the server adds that column on startup if a database
  lacks it (`ALTER TABLE lessons ADD COLUMN IF NOT EXISTS section_order TEXT[]`).
- **Existing databases.** The table is created automatically when the server
  starts (`backend/db/attachments.sql`, which never touches existing data), so
  no reset is needed.

## Practice quizzes (Google Forms or an external link)

Each module's practice quiz is a Google Form embedded on the quiz page. The app
only stores the form's link; Google handles the questions, grading, and
responses (see the form's Responses tab, or link it to a Google Sheet). The app
does not see scores.

To add a quiz to a module:

1. Create the form in Google Forms. In **Settings**, turn on **Make
   this a quiz**, set **Release grade** to _Immediately after each submission_,
   and enable showing missed questions and correct answers.
2. Under **Settings → Responses**, make sure the form is **not** restricted to
   an organization (and doesn't require sign-in). Google can't show its login
   page inside an embed, so a restricted form appears blank to students.
   Google Forms has no LaTeX support, so write math with Unicode symbols or
   images.
3. In the form, choose **Send**, open the **`< >`** tab, and copy the embed
   code.
4. Sign in to the app as an admin, open **Admin dashboard → Edit** on the
   module, and paste the embed code (or just the link inside it) into **Practice
   quiz (Google Form)**, then **Save quiz**. Use **Preview as student** to check
   it, and **Remove quiz** to take it down.

**Quizzes on other sites.** The link doesn't have to be a Google Form. Paste any
`http(s)` link and students get a button that opens it in a new tab (it is not
embedded). Google Form links are the only ones embedded in the page. The
"Try the practice quiz" button only appears for modules that have a quiz.

### Upgrading an existing database

Modules no longer have a `slug` (nothing used it). The server drops the old column
on startup, so existing databases need no manual step.

The `users` table changed shape when Shibboleth sign-in was added (Onyen
required, a `super_admin` role, `active`, and audit columns). The app refuses to
start against the old shape. It was never populated, so to keep your modules and
lessons, recreate just that table: `DROP TABLE IF EXISTS users;` then run the
`CREATE TABLE users` statement from `backend/db/schema.sql`.

Running `npm --prefix backend run db:setup` rebuilds the whole schema (and
erases all data). To keep your existing data, run this instead. It adds the new column and
removes the old native-quiz table, which deletes any quiz questions stored in
it:

```bash
psql discrete_math_review -c "ALTER TABLE modules ADD COLUMN IF NOT EXISTS quiz_form_url TEXT; DROP TABLE IF EXISTS quiz_questions;"
```

## Testing

Automated tests use [Vitest](https://vitest.dev). See the team test plan for
the full list of test cases and IDs (BU-, BR-, BI-, FU-).

| Suite    | Location                          | What it covers                                                                                                                                     |
| -------- | --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Backend  | `backend/tests/`                  | Quiz-link validation, Shibboleth sign-in and roles, route behavior (mocked database), and API + real Postgres integration tests (supertest).       |
| Frontend | `frontend/src/**/*.test.{js,jsx}` | API client, auth context, protected routes, navbar, landing by role, lecture markdown renderer, and the student/admin/user pages (mocked `fetch`). |

### One-time setup

The backend integration tests run against a real Postgres database named
`discrete_math_review_test`. They drop and recreate every table in it, so they
refuse to run against any database whose name does not end in `_test`.

```bash
createdb discrete_math_review_test
npm run install:all
```

The tests connect with the `PG*` settings from `backend/.env` (or from real
environment variables, which take priority), but always use the
`discrete_math_review_test` database. To use a different test database name, set
`PGDATABASE_TEST`.

### Running the tests

```bash
npm test                      # backend, then frontend
npm --prefix backend test     # backend only
npm --prefix frontend test    # frontend only
npm --prefix backend run test:watch   # re-run on change (also in frontend)
```

CI (`.github/workflows/ci.yml`) runs both suites against a Postgres 16 service
container on every pull request.
