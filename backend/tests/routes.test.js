import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';

// Route tests never reach Postgres: the connection pool is replaced with a
// stub whose query() each test programs.
vi.mock('../src/db.js', () => ({ pool: { query: vi.fn(), connect: vi.fn() } }));

// These tests are about the routes, not about signing in (auth.test.js and
// the integration tests cover that), so the sign-in step is replaced by a
// stub: the caller's role comes from an `x-test-role` header, defaulting to a
// student, and no database lookup is made.
vi.mock('../src/auth.js', async (importOriginal) => ({
  ...(await importOriginal()),
  authenticate: (req, _res, next) => {
    req.user = {
      id: Number(req.get('x-test-user-id') ?? 1),
      onyen: 'tester',
      role: req.get('x-test-role') ?? 'student',
    };
    next();
  },
}));

const { pool } = await import('../src/db.js');
const { default: app } = await import('../src/app.js');

const ADMIN = { 'x-test-role': 'admin' };
const SUPER_ADMIN = { 'x-test-role': 'super_admin' };
const EDITOR_LINK = 'https://docs.google.com/forms/d/ABC/edit';

beforeEach(() => {
  pool.query.mockReset();
  pool.connect.mockReset();
});

describe('GET /api/health', () => {
  // BR-01
  it('returns ok', async () => {
    const res = await request(app).get('/api/health');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });
});

describe('GET /api/modules', () => {
  // BR-02
  it('filters to published modules for a student', async () => {
    pool.query.mockResolvedValue({ rows: [] });

    const res = await request(app).get('/api/modules');

    expect(res.status).toBe(200);
    expect(pool.query.mock.calls[0][0]).toContain('WHERE published = true');
  });

  it('does not filter for an admin', async () => {
    pool.query.mockResolvedValue({ rows: [] });

    await request(app).get('/api/modules').set(ADMIN);

    expect(pool.query.mock.calls[0][0]).not.toContain('published = true');
  });
});

describe('GET /api/modules/:id', () => {
  // BR-03
  it('returns 404 when the module does not exist', async () => {
    pool.query.mockResolvedValueOnce({ rows: [] });

    const res = await request(app).get('/api/modules/9999');

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'Module not found.' });
  });

  it('returns 404 for a draft module when the caller is a student', async () => {
    pool.query.mockResolvedValueOnce({
      rows: [{ id: 3, title: 'Draft', published: false }],
    });

    const res = await request(app).get('/api/modules/3');

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'Module not found.' });
  });

  it('returns a draft module with its lessons for an admin', async () => {
    pool.query
      .mockResolvedValueOnce({
        rows: [{ id: 3, title: 'Draft', published: false }],
      })
      .mockResolvedValueOnce({ rows: [{ id: 7, title: 'Lesson' }] })
      .mockResolvedValueOnce({ rows: [] });

    const res = await request(app).get('/api/modules/3').set(ADMIN);

    expect(res.status).toBe(200);
    expect(res.body.title).toBe('Draft');
    expect(res.body.lessons).toEqual([
      { id: 7, title: 'Lesson', attachments: [] },
    ]);
  });
});

describe('POST /api/modules', () => {
  // BR-04
  it('returns 403 for a student and writes nothing', async () => {
    const res = await request(app)
      .post('/api/modules')
      .send({ title: 'Graphs' });

    expect(res.status).toBe(403);
    expect(res.body).toEqual({ error: 'Admin access required.' });
    expect(pool.query).not.toHaveBeenCalled();
  });

  // BR-05
  it('returns 400 when the title is missing', async () => {
    const res = await request(app)
      .post('/api/modules')
      .set(ADMIN)
      .send({ title: '   ' });

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: 'A module needs a title.' });
    expect(pool.query).not.toHaveBeenCalled();
  });

  it('creates the module and returns 201 for a valid body', async () => {
    const created = {
      id: 4,
      title: 'Graphs',
      published: false,
    };
    pool.query.mockResolvedValueOnce({ rows: [created] });

    const res = await request(app)
      .post('/api/modules')
      .set(ADMIN)
      .send({ title: 'Graphs' });

    expect(res.status).toBe(201);
    expect(res.body).toEqual(created);
    // title, description (default ''), published (default false)
    expect(pool.query.mock.calls[0][1]).toEqual(['Graphs', '', false]);
  });
});

describe('PUT /api/modules/:id', () => {
  // BR-06
  it('rejects an editor link with 400 and writes nothing', async () => {
    const res = await request(app)
      .put('/api/modules/1')
      .set(ADMIN)
      .send({ quiz_form_url: EDITOR_LINK });

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(
      /^That isn't a shareable Google Form link\./,
    );
    expect(pool.query).not.toHaveBeenCalled();
  });

  it('clears the quiz when quiz_form_url is an empty string', async () => {
    pool.query.mockResolvedValueOnce({
      rows: [{ id: 1, quiz_form_url: null }],
    });

    const res = await request(app)
      .put('/api/modules/1')
      .set(ADMIN)
      .send({ quiz_form_url: '' });

    expect(res.status).toBe(200);
    expect(res.body.quiz_form_url).toBeNull();
    // [title, description, published, updatesQuizForm, quizFormUrl, id]
    const params = pool.query.mock.calls[0][1];
    expect(params[3]).toBe(true);
    expect(params[4]).toBeNull();
  });

  it('leaves the quiz alone when quiz_form_url is not in the body', async () => {
    pool.query.mockResolvedValueOnce({ rows: [{ id: 1, title: 'New' }] });

    await request(app).put('/api/modules/1').set(ADMIN).send({ title: 'New' });

    expect(pool.query.mock.calls[0][1][3]).toBe(false);
  });
});

describe('/api/lessons', () => {
  // BR-07
  it('POST returns 403 for a student', async () => {
    const res = await request(app)
      .post('/api/lessons')
      .send({ module_id: 1, title: 'L' });

    expect(res.status).toBe(403);
    expect(pool.query).not.toHaveBeenCalled();
  });

  it('POST returns 400 for an admin when module_id is missing', async () => {
    const res = await request(app)
      .post('/api/lessons')
      .set(ADMIN)
      .send({ title: 'L' });

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: 'module_id and title are required.' });
  });

  // BR-08
  it('PUT returns 404 when the lesson does not exist', async () => {
    pool.query.mockResolvedValueOnce({ rows: [] });

    const res = await request(app)
      .put('/api/lessons/9999')
      .set(ADMIN)
      .send({ title: 'X' });

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'Lesson not found.' });
  });

  it('PUT saves a pasted YouTube link as the canonical embed URL', async () => {
    pool.query.mockResolvedValueOnce({ rows: [{ id: 3 }] });

    const res = await request(app)
      .put('/api/lessons/3')
      .set(ADMIN)
      .send({ video_url: 'https://youtu.be/dQw4w9WgXcQ' });

    expect(res.status).toBe(200);
    // [title, content_md, updatesVideo, videoUrl, id]
    expect(pool.query.mock.calls[0][1]).toEqual([
      undefined,
      undefined,
      true,
      'https://www.youtube.com/embed/dQw4w9WgXcQ',
      '3',
    ]);
  });

  it('PUT removes the video when video_url is empty', async () => {
    pool.query.mockResolvedValueOnce({ rows: [{ id: 3 }] });

    await request(app).put('/api/lessons/3').set(ADMIN).send({ video_url: '' });

    const params = pool.query.mock.calls[0][1];
    expect(params[2]).toBe(true);
    expect(params[3]).toBeNull();
  });

  it('PUT leaves the video alone when video_url is not sent', async () => {
    pool.query.mockResolvedValueOnce({ rows: [{ id: 3 }] });

    await request(app)
      .put('/api/lessons/3')
      .set(ADMIN)
      .send({ content_md: '' });

    const params = pool.query.mock.calls[0][1];
    expect(params[1]).toBe('');
    expect(params[2]).toBe(false);
  });

  it('PUT rejects a video link that is not YouTube', async () => {
    const res = await request(app)
      .put('/api/lessons/3')
      .set(ADMIN)
      .send({ video_url: 'https://example.com/video' });

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/Only YouTube/);
    expect(pool.query).not.toHaveBeenCalled();
  });

  it('POST rejects a video link that is not YouTube', async () => {
    const res = await request(app)
      .post('/api/lessons')
      .set(ADMIN)
      .send({ module_id: 1, title: 'L', video_url: 'javascript:alert(1)' });

    expect(res.status).toBe(400);
    expect(pool.query).not.toHaveBeenCalled();
  });
});

describe('PUT /api/lessons/:id/order', () => {
  const put = (sections, headers = ADMIN) =>
    request(app).put('/api/lessons/3/order').set(headers).send({ sections });

  it('returns 403 for a student', async () => {
    const res = await put(['video', 'text', 'documents'], {});

    expect(res.status).toBe(403);
    expect(pool.query).not.toHaveBeenCalled();
  });

  it('saves the new order', async () => {
    pool.query.mockResolvedValueOnce({
      rows: [{ id: 3, section_order: ['documents', 'video', 'text'] }],
    });

    const res = await put(['documents', 'video', 'text']);

    expect(res.status).toBe(200);
    expect(res.body.section_order).toEqual(['documents', 'video', 'text']);
    expect(pool.query.mock.calls[0][1]).toEqual([
      ['documents', 'video', 'text'],
      '3',
    ]);
  });

  it.each([
    ['a missing section', ['video', 'text']],
    ['a repeated section', ['video', 'video', 'text']],
    ['an unknown section', ['video', 'text', 'quiz']],
    ['something that is not a list', 'video,text,documents'],
  ])('rejects %s', async (_name, sections) => {
    const res = await put(sections);

    expect(res.status).toBe(400);
    expect(pool.query).not.toHaveBeenCalled();
  });

  it('returns 404 when the lesson does not exist', async () => {
    pool.query.mockResolvedValueOnce({ rows: [] });

    const res = await put(['video', 'text', 'documents']);

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'Lesson not found.' });
  });
});

describe('PUT /api/lessons/:id/attachments/order', () => {
  const put = (ids, headers = ADMIN) =>
    request(app)
      .put('/api/lessons/3/attachments/order')
      .set(headers)
      .send({ ids });

  it('returns 403 for a student', async () => {
    const res = await put([1, 2], {});

    expect(res.status).toBe(403);
    expect(pool.query).not.toHaveBeenCalled();
  });

  it('numbers the documents in the order given and returns them', async () => {
    pool.query
      .mockResolvedValueOnce({ rows: [{ id: 1 }, { id: 2 }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ id: 2 }, { id: 1 }] });

    const res = await put([2, 1]);

    expect(res.status).toBe(200);
    expect(res.body).toEqual([{ id: 2 }, { id: 1 }]);
    expect(pool.query.mock.calls[1][1]).toEqual([[2, 1], 3]);
  });

  it.each([
    ['not a list', 'nope'],
    ['a repeated id', [1, 1]],
    ['a non-numeric id', [1, 'x']],
  ])('rejects %s', async (_name, ids) => {
    const res = await put(ids);

    expect(res.status).toBe(400);
    expect(pool.query).not.toHaveBeenCalled();
  });

  it("returns 409 when the list is not exactly this lesson's documents", async () => {
    pool.query.mockResolvedValueOnce({ rows: [{ id: 1 }, { id: 2 }] });

    const missing = await put([1]);
    expect(missing.status).toBe(409);

    pool.query.mockResolvedValueOnce({ rows: [{ id: 1 }, { id: 2 }] });
    const foreign = await put([1, 99]);
    expect(foreign.status).toBe(409);
    // Neither attempt got as far as changing anything.
    expect(pool.query).toHaveBeenCalledTimes(2);
  });
});

describe('super admin privileges on module routes', () => {
  it('lets a super admin see draft modules like an admin does', async () => {
    pool.query.mockResolvedValue({ rows: [] });

    await request(app).get('/api/modules').set(SUPER_ADMIN);

    expect(pool.query.mock.calls[0][0]).not.toContain('published = true');
  });

  it('lets a super admin create a module', async () => {
    pool.query.mockResolvedValue({ rows: [{ id: 9 }] });

    const res = await request(app)
      .post('/api/modules')
      .set(SUPER_ADMIN)
      .send({ title: 'X' });

    expect(res.status).toBe(201);
  });
});

describe('GET /api/auth/me', () => {
  it("returns the caller's Onyen and role", async () => {
    const res = await request(app).get('/api/auth/me').set(ADMIN);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ onyen: 'tester', role: 'admin' });
  });
});

describe('/api/users is for super admins only', () => {
  it.each([
    ['a student', {}],
    ['an admin', ADMIN],
  ])('returns 403 for %s on every users route', async (_who, headers) => {
    for (const [method, url] of [
      ['get', '/api/users'],
      ['post', '/api/users'],
      ['patch', '/api/users/2'],
      ['delete', '/api/users/2'],
    ]) {
      const res = await request(app)[method](url).set(headers).send({});

      expect(res.status).toBe(403);
      expect(res.body).toEqual({ error: 'Super admin access required.' });
    }
    expect(pool.query).not.toHaveBeenCalled();
  });

  it('lists users for a super admin', async () => {
    pool.query.mockResolvedValue({ rows: [{ id: 1, onyen: 'kristtor' }] });

    const res = await request(app).get('/api/users').set(SUPER_ADMIN);

    expect(res.status).toBe(200);
    expect(res.body).toEqual([{ id: 1, onyen: 'kristtor' }]);
  });
});

describe('POST /api/users validation', () => {
  it.each(['', 'not an onyen', 'a;b', 'x'.repeat(40), 42, null])(
    'rejects the Onyen %j',
    async (onyen) => {
      const res = await request(app)
        .post('/api/users')
        .set(SUPER_ADMIN)
        .send({ onyen, role: 'admin' });

      expect(res.status).toBe(400);
      expect(pool.query).not.toHaveBeenCalled();
    },
  );

  it('rejects an unknown role', async () => {
    const res = await request(app)
      .post('/api/users')
      .set(SUPER_ADMIN)
      .send({ onyen: 'someone', role: 'root' });

    expect(res.status).toBe(400);
    expect(pool.query).not.toHaveBeenCalled();
  });

  it('normalizes the Onyen to lowercase and creates the account', async () => {
    pool.query.mockResolvedValue({
      rows: [{ id: 5, onyen: 'someone', role: 'admin', active: true }],
    });

    const res = await request(app)
      .post('/api/users')
      .set({ ...SUPER_ADMIN, 'x-test-user-id': '1' })
      .send({ onyen: '  SomeOne ', role: 'admin' });

    expect(res.status).toBe(201);
    expect(pool.query.mock.calls[0][1]).toEqual(['someone', 'admin', 1]);
  });

  it('returns 409 when that Onyen already has an account', async () => {
    pool.query.mockResolvedValue({ rows: [] });

    const res = await request(app)
      .post('/api/users')
      .set(SUPER_ADMIN)
      .send({ onyen: 'someone' });

    expect(res.status).toBe(409);
  });
});

describe('PATCH /api/users/:id validation', () => {
  it.each([
    ['nothing to change', {}],
    ['an unknown role', { role: 'root' }],
    ['a non-boolean active', { active: 'no' }],
  ])('returns 400 for %s', async (_name, body) => {
    const res = await request(app)
      .patch('/api/users/2')
      .set(SUPER_ADMIN)
      .send(body);

    expect(res.status).toBe(400);
    expect(pool.connect).not.toHaveBeenCalled();
  });

  it('returns 404 for a non-numeric id', async () => {
    const res = await request(app)
      .patch('/api/users/abc')
      .set(SUPER_ADMIN)
      .send({ role: 'admin' });

    expect(res.status).toBe(404);
  });

  it("refuses to change the caller's own account", async () => {
    const res = await request(app)
      .patch('/api/users/1')
      .set({ ...SUPER_ADMIN, 'x-test-user-id': '1' })
      .send({ role: 'student' });

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/your own/);
    expect(pool.connect).not.toHaveBeenCalled();
  });
});

describe('DELETE /api/users/:id validation', () => {
  it('returns 404 for a non-numeric id', async () => {
    const res = await request(app).delete('/api/users/abc').set(SUPER_ADMIN);

    expect(res.status).toBe(404);
    expect(pool.connect).not.toHaveBeenCalled();
  });

  it("refuses to delete the caller's own account", async () => {
    const res = await request(app)
      .delete('/api/users/1')
      .set({ ...SUPER_ADMIN, 'x-test-user-id': '1' });

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/your own/);
    expect(pool.connect).not.toHaveBeenCalled();
  });
});

describe('unknown routes and server errors', () => {
  // BR-09
  it('returns a JSON 404 for an unknown /api route', async () => {
    const res = await request(app).get('/api/doesnotexist');

    expect(res.status).toBe(404);
    expect(res.headers['content-type']).toMatch(/application\/json/);
    expect(res.body).toEqual({ error: 'Not found.' });
  });

  // BR-10
  it('returns a generic 500 with no stack trace when the database throws', async () => {
    const consoleError = vi
      .spyOn(console, 'error')
      .mockImplementation(() => {});
    pool.query.mockRejectedValueOnce(new Error('connection refused'));

    const res = await request(app).get('/api/modules');

    expect(res.status).toBe(500);
    expect(res.body).toEqual({
      error: 'Something went wrong on the server. Check the backend logs.',
    });
    expect(JSON.stringify(res.body)).not.toContain('connection refused');
    expect(consoleError).toHaveBeenCalled();

    consoleError.mockRestore();
  });
});
