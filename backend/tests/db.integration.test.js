import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import request from 'supertest';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import path from 'path';

import { pool } from '../src/db.js';
import app from '../src/app.js';
import { bootstrapSuperAdmins } from '../src/bootstrap.js';

// These tests run against a REAL Postgres database. schema.sql drops and
// recreates every table, so refuse to run unless we are pointed at a database
// whose name ends in _test. vitest.config.js sets PGDATABASE accordingly.
const dbName = process.env.PGDATABASE ?? '';
if (!dbName.endsWith('_test')) {
  throw new Error(
    `Refusing to run integration tests against "${dbName}": ` +
      'the database name must end in _test.',
  );
}

const dbDir = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  'db',
);
const schema = readFileSync(path.join(dbDir, 'schema.sql'), 'utf8');
const attachments = readFileSync(path.join(dbDir, 'attachments.sql'), 'utf8');
const seed = readFileSync(path.join(dbDir, 'seed.sql'), 'utf8');

// Requests look exactly like the ones the Shibboleth proxy forwards: the
// Onyen in `uid` plus the shared spoof key. (vitest.config.js sets the key.)
const as = (onyen) => ({
  uid: onyen,
  'shib-spoof-check': process.env.SHIB_SPOOFKEY,
});
const STUDENT = as('studentuser');
const ADMIN = as('adminuser');
const SUPER = as('superuser');
const FORM = 'https://docs.google.com/forms/d/e/1FAIpQLSabc123/viewform';

async function resetDatabase() {
  await pool.query(schema);
  await pool.query(attachments);
  await pool.query(seed);
  await pool.query(
    `INSERT INTO users (onyen, role) VALUES
       ('studentuser', 'student'), ('adminuser', 'admin'), ('superuser', 'super_admin')`,
  );
}

const userRow = async (onyen) =>
  (await pool.query('SELECT * FROM users WHERE onyen = $1', [onyen])).rows[0];

beforeAll(resetDatabase);
beforeEach(resetDatabase);
afterAll(() => pool.end());

describe('seed data through the API', () => {
  // BI-01
  it('shows a student only the published modules, in order', async () => {
    const res = await request(app).get('/api/modules').set(STUDENT);

    expect(res.status).toBe(200);
    expect(res.body.map((m) => m.title)).toEqual([
      'Propositional Logic',
      'Set Theory',
    ]);
  });

  it('shows an admin every module including the draft', async () => {
    // The seed data has no draft, so create one first.
    await request(app)
      .post('/api/modules')
      .set(ADMIN)
      .send({ title: 'Draft Module' });

    const res = await request(app).get('/api/modules').set(ADMIN);

    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(3);
    expect(res.body.filter((m) => !m.published)).toHaveLength(1);
  });

  it('shows a super admin the draft too', async () => {
    await request(app)
      .post('/api/modules')
      .set(ADMIN)
      .send({ title: 'Draft Module' });

    const res = await request(app).get('/api/modules').set(SUPER);

    expect(res.body).toHaveLength(3);
  });
});

describe('creating a module', () => {
  // BI-02
  it('appends it with order_index MAX + 1 and defaults to unpublished', async () => {
    const res = await request(app)
      .post('/api/modules')
      .set(ADMIN)
      .send({ title: 'Graph Theory' });

    expect(res.status).toBe(201);
    // The seed has two modules (order_index 1 and 2), so the next one is 3.
    expect(res.body.order_index).toBe(3);
    expect(res.body.published).toBe(false);

    // ...and a student still cannot see it.
    const student = await request(app).get('/api/modules').set(STUDENT);
    expect(student.body.map((m) => m.title)).not.toContain('Graph Theory');
  });
});

describe('updating a module', () => {
  // BI-03
  it('changes only the fields that were sent and bumps updated_at', async () => {
    const before = (await request(app).get('/api/modules/1').set(STUDENT)).body;

    const res = await request(app)
      .put('/api/modules/1')
      .set(ADMIN)
      .send({ title: 'Renamed Module' });

    expect(res.status).toBe(200);
    expect(res.body.title).toBe('Renamed Module');
    expect(res.body.description).toBe(before.description);
    expect(res.body.published).toBe(before.published);
    expect(res.body.quiz_form_url).toBe(before.quiz_form_url);
    expect(new Date(res.body.updated_at).getTime()).toBeGreaterThan(
      new Date(before.updated_at).getTime(),
    );
  });

  // BI-04
  it('stores the canonical quiz link, then clears it with an empty string', async () => {
    const saved = await request(app)
      .put('/api/modules/1')
      .set(ADMIN)
      .send({ quiz_form_url: `<iframe src="${FORM}"></iframe>` });

    expect(saved.status).toBe(200);
    expect(saved.body.quiz_form_url).toBe(`${FORM}?embedded=true`);

    const cleared = await request(app)
      .put('/api/modules/1')
      .set(ADMIN)
      .send({ quiz_form_url: '' });

    expect(cleared.status).toBe(200);
    expect(cleared.body.quiz_form_url).toBeNull();

    const reread = await request(app).get('/api/modules/1').set(STUDENT);
    expect(reread.body.quiz_form_url).toBeNull();
  });
});

describe('signing in', () => {
  it('creates a student account the first time an Onyen is seen, once', async () => {
    const first = await request(app).get('/api/auth/me').set(as('newcomer'));
    const second = await request(app).get('/api/auth/me').set(as('NEWCOMER'));

    expect(first.body).toEqual({ onyen: 'newcomer', role: 'student' });
    expect(second.body).toEqual({ onyen: 'newcomer', role: 'student' });
    const { rows } = await pool.query(
      "SELECT * FROM users WHERE onyen = 'newcomer'",
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].last_login_at).not.toBeNull();
  });

  it('reports each existing account with its stored role', async () => {
    for (const [headers, role] of [
      [STUDENT, 'student'],
      [ADMIN, 'admin'],
      [SUPER, 'super_admin'],
    ]) {
      const res = await request(app).get('/api/auth/me').set(headers);
      expect(res.body.role).toBe(role);
    }
  });

  it('rejects a request that did not come through Shibboleth', async () => {
    const res = await request(app)
      .get('/api/auth/me')
      .set({ uid: 'superuser' });

    expect(res.status).toBe(401);
  });

  it('ignores the old x-user-role header completely', async () => {
    const res = await request(app)
      .post('/api/modules')
      .set({ ...STUDENT, 'x-user-role': 'admin' })
      .send({ title: 'Sneaky' });

    expect(res.status).toBe(403);
  });

  it('keeps students out of admin and user-management routes', async () => {
    const create = await request(app)
      .post('/api/modules')
      .set(STUDENT)
      .send({ title: 'X' });
    const users = await request(app).get('/api/users').set(STUDENT);

    expect(create.status).toBe(403);
    expect(users.status).toBe(403);
  });

  it('keeps admins out of user management', async () => {
    const list = await request(app).get('/api/users').set(ADMIN);
    const promote = await request(app)
      .post('/api/users')
      .set(ADMIN)
      .send({ onyen: 'friend', role: 'super_admin' });

    expect(list.status).toBe(403);
    expect(promote.status).toBe(403);
    expect(await userRow('friend')).toBeUndefined();
  });
});

describe('managing users (super admin)', () => {
  it('lists super admins first, then admins, then students', async () => {
    const res = await request(app).get('/api/users').set(SUPER);

    expect(res.status).toBe(200);
    expect(res.body.map((u) => u.onyen)).toEqual([
      'superuser',
      'adminuser',
      'studentuser',
    ]);
  });

  it('adds an admin before they have ever signed in, and they arrive as admin', async () => {
    const added = await request(app)
      .post('/api/users')
      .set(SUPER)
      .send({ onyen: 'FutureAdmin', role: 'admin' });

    expect(added.status).toBe(201);
    expect(added.body).toMatchObject({ onyen: 'futureadmin', role: 'admin' });

    const arrives = await request(app)
      .get('/api/auth/me')
      .set(as('futureadmin'));
    expect(arrives.body.role).toBe('admin');
    const { rows } = await pool.query(
      "SELECT 1 FROM users WHERE onyen = 'futureadmin'",
    );
    expect(rows).toHaveLength(1);
  });

  it('returns 409 for an Onyen that already has an account', async () => {
    const res = await request(app)
      .post('/api/users')
      .set(SUPER)
      .send({ onyen: 'studentuser', role: 'admin' });

    expect(res.status).toBe(409);
    expect((await userRow('studentuser')).role).toBe('student');
  });

  it("changes a role, which applies on that person's very next request", async () => {
    const id = (await userRow('studentuser')).id;

    const denied = await request(app)
      .post('/api/modules')
      .set(STUDENT)
      .send({ title: 'One' });
    expect(denied.status).toBe(403);

    const promote = await request(app)
      .patch(`/api/users/${id}`)
      .set(SUPER)
      .send({ role: 'admin' });
    expect(promote.status).toBe(200);
    expect(promote.body.role).toBe('admin');

    const allowed = await request(app)
      .post('/api/modules')
      .set(STUDENT)
      .send({ title: 'One' });
    expect(allowed.status).toBe(201);

    await request(app)
      .patch(`/api/users/${id}`)
      .set(SUPER)
      .send({ role: 'student' });
    const deniedAgain = await request(app)
      .post('/api/modules')
      .set(STUDENT)
      .send({ title: 'Two' });
    expect(deniedAgain.status).toBe(403);
  });

  it('records who changed a role and when', async () => {
    const id = (await userRow('studentuser')).id;
    await request(app)
      .patch(`/api/users/${id}`)
      .set(SUPER)
      .send({ role: 'admin' });

    const list = (await request(app).get('/api/users').set(SUPER)).body;
    const changed = list.find((u) => u.onyen === 'studentuser');

    expect(changed.role_changed_by).toBe('superuser');
    expect(changed.role_changed_at).not.toBeNull();
  });

  it('does not touch the audit columns when only active changes', async () => {
    const id = (await userRow('studentuser')).id;
    await request(app)
      .patch(`/api/users/${id}`)
      .set(SUPER)
      .send({ active: false });

    const row = await userRow('studentuser');

    expect(row.role_changed_at).toBeNull();
    expect(row.role_changed_by).toBeNull();
  });

  it('deactivating blocks sign-in immediately; reactivating restores it', async () => {
    const id = (await userRow('studentuser')).id;

    await request(app)
      .patch(`/api/users/${id}`)
      .set(SUPER)
      .send({ active: false });
    const blocked = await request(app).get('/api/modules').set(STUDENT);
    expect(blocked.status).toBe(403);
    expect(blocked.body.error).toMatch(/deactivated/);

    await request(app)
      .patch(`/api/users/${id}`)
      .set(SUPER)
      .send({ active: true });
    const back = await request(app).get('/api/modules').set(STUDENT);
    expect(back.status).toBe(200);
  });

  it('will not let a super admin change their own account', async () => {
    const id = (await userRow('superuser')).id;

    const demote = await request(app)
      .patch(`/api/users/${id}`)
      .set(SUPER)
      .send({ role: 'student' });
    const deactivate = await request(app)
      .patch(`/api/users/${id}`)
      .set(SUPER)
      .send({ active: false });

    expect(demote.status).toBe(400);
    expect(deactivate.status).toBe(400);
    expect(await userRow('superuser')).toMatchObject({
      role: 'super_admin',
      active: true,
    });
  });

  it('returns 404 for a user that does not exist', async () => {
    const res = await request(app)
      .patch('/api/users/99999')
      .set(SUPER)
      .send({ role: 'admin' });

    expect(res.status).toBe(404);
  });

  it('can demote another super admin while one remains', async () => {
    const other = await request(app)
      .post('/api/users')
      .set(SUPER)
      .send({ onyen: 'secondsuper', role: 'super_admin' });

    const res = await request(app)
      .patch(`/api/users/${other.body.id}`)
      .set(SUPER)
      .send({ role: 'admin' });

    expect(res.status).toBe(200);
  });

  it('two super admins demoting each other at once never leaves zero', async () => {
    const other = await request(app)
      .post('/api/users')
      .set(SUPER)
      .send({ onyen: 'secondsuper', role: 'super_admin' });
    const superId = (await userRow('superuser')).id;

    // Each request may succeed, fail the guard, or lose a deadlock; whichever
    // happens, the app must still have an active super admin afterwards.
    await Promise.all([
      request(app)
        .patch(`/api/users/${other.body.id}`)
        .set(SUPER)
        .send({ role: 'student' }),
      request(app)
        .patch(`/api/users/${superId}`)
        .set(as('secondsuper'))
        .send({ role: 'student' }),
    ]);

    const { rows } = await pool.query(
      "SELECT count(*)::int AS n FROM users WHERE role = 'super_admin' AND active",
    );
    expect(rows[0].n).toBeGreaterThanOrEqual(1);
  });
});

describe('deleting users', () => {
  const remove = (id, headers = SUPER) =>
    request(app).delete(`/api/users/${id}`).set(headers);

  it('removes the account from the list', async () => {
    const id = (await userRow('studentuser')).id;

    const res = await remove(id);

    expect(res.status).toBe(204);
    const list = (await request(app).get('/api/users').set(SUPER)).body;
    expect(list.map((u) => u.onyen)).not.toContain('studentuser');
  });

  it('gives a deleted person a new student account if they return', async () => {
    const before = await userRow('adminuser');
    await pool.query('UPDATE users SET active = false WHERE id = $1', [
      before.id,
    ]);
    await remove(before.id);

    const res = await request(app).get('/api/auth/me').set(ADMIN);

    expect(res.body).toEqual({ onyen: 'adminuser', role: 'student' });
    expect((await userRow('adminuser')).id).not.toBe(before.id);
  });

  it('keeps what they did, without their name on it', async () => {
    const other = await request(app)
      .post('/api/users')
      .set(SUPER)
      .send({ onyen: 'secondsuper', role: 'super_admin' });
    const up = await request(app)
      .post('/api/lessons/1/attachments')
      .query({ name: 'notes.pdf' })
      .set(as('secondsuper'))
      .set('Content-Type', 'application/octet-stream')
      .send(Buffer.from('%PDF-1.7 stand-in'));
    const studentId = (await userRow('studentuser')).id;
    await request(app)
      .patch(`/api/users/${studentId}`)
      .set(as('secondsuper'))
      .send({ role: 'admin' });

    const res = await remove(other.body.id);

    expect(res.status).toBe(204);
    const { rows } = await pool.query(
      'SELECT created_by FROM lesson_attachments WHERE id = $1',
      [up.body.id],
    );
    expect(rows).toEqual([{ created_by: null }]);
    expect(await userRow('studentuser')).toMatchObject({
      role: 'admin',
      role_changed_by: null,
    });
  });

  it('will not let a super admin delete their own account', async () => {
    const id = (await userRow('superuser')).id;

    const res = await remove(id);

    expect(res.status).toBe(400);
    expect(await userRow('superuser')).toBeDefined();
  });

  it('returns 404 for a user that does not exist', async () => {
    expect((await remove(99999)).status).toBe(404);
  });

  it('two super admins deleting each other at once never leaves zero', async () => {
    const other = await request(app)
      .post('/api/users')
      .set(SUPER)
      .send({ onyen: 'secondsuper', role: 'super_admin' });
    const superId = (await userRow('superuser')).id;

    await Promise.all([
      remove(other.body.id),
      remove(superId, as('secondsuper')),
    ]);

    const { rows } = await pool.query(
      "SELECT count(*)::int AS n FROM users WHERE role = 'super_admin' AND active",
    );
    expect(rows[0].n).toBeGreaterThanOrEqual(1);
  });
});

describe('the users table itself', () => {
  it.each([
    ['an uppercase Onyen', 'UPPER', 'student'],
    ['an Onyen with punctuation', 'a.b', 'student'],
    ['a role that does not exist', 'someone', 'root'],
  ])('rejects %s', async (_name, onyen, role) => {
    await expect(
      pool.query('INSERT INTO users (onyen, role) VALUES ($1, $2)', [
        onyen,
        role,
      ]),
    ).rejects.toThrow();
  });
});

describe('bootstrapping the first super admin', () => {
  it('does nothing while a super admin already exists', async () => {
    const promoted = await bootstrapSuperAdmins(pool, 'studentuser');

    expect(promoted).toEqual([]);
    expect((await userRow('studentuser')).role).toBe('student');
  });

  it('promotes the listed Onyens (new or existing) when there is none', async () => {
    await pool.query(
      "UPDATE users SET role = 'student' WHERE role = 'super_admin'",
    );

    const promoted = await bootstrapSuperAdmins(pool, 'studentuser, brandnew');

    expect(promoted).toEqual(['studentuser', 'brandnew']);
    expect((await userRow('studentuser')).role).toBe('super_admin');
    expect((await userRow('brandnew')).role).toBe('super_admin');
  });

  it('reactivates a deactivated account it promotes', async () => {
    await pool.query(
      "UPDATE users SET role = 'student' WHERE role = 'super_admin'",
    );
    await pool.query(
      "UPDATE users SET active = false WHERE onyen = 'studentuser'",
    );

    await bootstrapSuperAdmins(pool, 'studentuser');

    expect(await userRow('studentuser')).toMatchObject({
      role: 'super_admin',
      active: true,
    });
  });
});

describe('lesson documents', () => {
  const PDF = Buffer.from('%PDF-1.7 a tiny stand-in for a real document');
  const post = (lessonId, name, body, headers = ADMIN) =>
    request(app)
      .post(`/api/lessons/${lessonId}/attachments`)
      .query({ name })
      .set(headers)
      .set('Content-Type', 'application/octet-stream')
      .send(body);

  it('stores a PDF, lists it on the lesson without its bytes, and serves it back', async () => {
    const up = await post(1, 'Week 1 notes.pdf', PDF);
    expect(up.status).toBe(201);
    expect(up.body).toMatchObject({
      lesson_id: 1,
      title: 'Week 1 notes',
      source_type: 'pdf',
      size_bytes: PDF.length,
      order_index: 1,
    });
    expect(up.body.content).toBeUndefined();

    const mod = await request(app).get('/api/modules/1').set(STUDENT);
    const lesson = mod.body.lessons.find((l) => l.id === 1);
    expect(lesson.attachments).toHaveLength(1);
    expect(lesson.attachments[0].id).toBe(up.body.id);
    expect(lesson.attachments[0].content).toBeUndefined();

    const file = await request(app)
      .get(`/api/attachments/${up.body.id}/file`)
      .set(STUDENT);
    expect(file.status).toBe(200);
    expect(file.headers['content-type']).toBe('application/pdf');
    expect(Buffer.compare(file.body, PDF)).toBe(0);
  });

  it('numbers documents in upload order within a lesson', async () => {
    await post(1, 'a.pdf', PDF);
    const second = await post(1, 'b.pdf', PDF);

    expect(second.body.order_index).toBe(2);
  });

  it("keeps a draft module's documents from students", async () => {
    const mod = await request(app)
      .post('/api/modules')
      .set(ADMIN)
      .send({ title: 'Draft docs' });
    const lesson = await request(app)
      .post('/api/lessons')
      .set(ADMIN)
      .send({ module_id: mod.body.id, title: 'L' });
    const up = await post(lesson.body.id, 'secret.pdf', PDF);

    const url = `/api/attachments/${up.body.id}/file`;
    expect((await request(app).get(url).set(STUDENT)).status).toBe(404);
    expect((await request(app).get(url).set(ADMIN)).status).toBe(200);
  });

  it('refuses students, and rejects files that are not what they claim', async () => {
    expect((await post(1, 'a.pdf', PDF, STUDENT)).status).toBe(403);
    expect((await post(1, 'a.pdf', Buffer.from('not a pdf'))).status).toBe(415);
    expect((await post(9999, 'a.pdf', PDF)).status).toBe(404);
  });

  it('renames and deletes, and disappears with its lesson or module', async () => {
    const a = await post(1, 'a.pdf', PDF);
    const renamed = await request(app)
      .patch(`/api/attachments/${a.body.id}`)
      .set(ADMIN)
      .send({ title: 'Better title' });
    expect(renamed.body.title).toBe('Better title');

    const del = await request(app)
      .delete(`/api/attachments/${a.body.id}`)
      .set(ADMIN);
    expect(del.status).toBe(204);

    await post(1, 'b.pdf', PDF);
    await request(app).delete('/api/lessons/1').set(ADMIN);
    const left = await pool.query('SELECT 1 FROM lesson_attachments');
    expect(left.rows).toHaveLength(0);

    const mod = await request(app)
      .post('/api/modules')
      .set(ADMIN)
      .send({ title: 'To delete' });
    const lesson = await request(app)
      .post('/api/lessons')
      .set(ADMIN)
      .send({ module_id: mod.body.id, title: 'L' });
    await post(lesson.body.id, 'c.pdf', PDF);
    await request(app).delete(`/api/modules/${mod.body.id}`).set(ADMIN);
    const left2 = await pool.query('SELECT 1 FROM lesson_attachments');
    expect(left2.rows).toHaveLength(0);
  });
});
