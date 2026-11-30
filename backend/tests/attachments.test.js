import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';

// Same approach as routes.test.js: no Postgres, no sign-in, and no LibreOffice.
vi.mock('../src/db.js', () => ({ pool: { query: vi.fn(), connect: vi.fn() } }));
vi.mock('../src/auth.js', async (importOriginal) => ({
  ...(await importOriginal()),
  authenticate: (req, _res, next) => {
    req.user = {
      id: 5,
      onyen: 'tester',
      role: req.get('x-test-role') ?? 'student',
    };
    next();
  },
}));
vi.mock('../src/convertToPdf.js', async (importOriginal) => ({
  ...(await importOriginal()),
  convertToPdf: vi.fn(),
}));

const { pool } = await import('../src/db.js');
const { convertToPdf, ConversionError } =
  await import('../src/convertToPdf.js');
const { default: app } = await import('../src/app.js');

const ADMIN = { 'x-test-role': 'admin' };
const PDF = Buffer.from('%PDF-1.7\n%fake body\n%' + '%EOF');
const PPTX = Buffer.concat([
  Buffer.from([0x50, 0x4b, 0x03, 0x04]),
  Buffer.from('fake pptx'),
]);
const PPT = Buffer.concat([
  Buffer.from([0xd0, 0xcf, 0x11, 0xe0]),
  Buffer.from('fake ppt'),
]);
const stored = { id: 9, lesson_id: 7, title: 'Week 1', source_type: 'pdf' };

const upload = (name, body, headers = ADMIN) =>
  request(app)
    .post('/api/lessons/7/attachments')
    .query({ name })
    .set(headers)
    .set('Content-Type', 'application/octet-stream')
    .send(body);

beforeEach(() => {
  pool.query.mockReset();
  convertToPdf.mockReset();
});

describe('POST /api/lessons/:lessonId/attachments', () => {
  it('refuses a student and stores nothing', async () => {
    const res = await upload('a.pdf', PDF, {});

    expect(res.status).toBe(403);
    expect(pool.query).not.toHaveBeenCalled();
  });

  it('stores a PDF as it is, titled after the file', async () => {
    pool.query
      .mockResolvedValueOnce({ rows: [{ id: 7 }] })
      .mockResolvedValueOnce({ rows: [stored] });

    const res = await upload('Week 1.pdf', PDF);

    expect(res.status).toBe(201);
    expect(res.body).toEqual(stored);
    expect(convertToPdf).not.toHaveBeenCalled();
    const [sql, params] = pool.query.mock.calls[1];
    expect(sql).toContain('INSERT INTO lesson_attachments');
    expect(params[0]).toBe(7);
    expect(params[1]).toBe('Week 1');
    expect(params[3]).toBe('pdf');
    expect(Buffer.compare(params[4], PDF)).toBe(0);
    expect(params[5]).toBe(PDF.length);
    expect(params[6]).toBe(5); // who uploaded it
  });

  it('converts a PowerPoint to PDF and stores the PDF', async () => {
    const converted = Buffer.from('%PDF-1.4 converted');
    convertToPdf.mockResolvedValueOnce(converted);
    pool.query
      .mockResolvedValueOnce({ rows: [{ id: 7 }] })
      .mockResolvedValueOnce({
        rows: [{ ...stored, source_type: 'presentation' }],
      });

    const res = await upload('Deck.pptx', PPTX);

    expect(res.status).toBe(201);
    expect(convertToPdf).toHaveBeenCalledWith(expect.any(Buffer), 'pptx');
    const params = pool.query.mock.calls[1][1];
    expect(params[2]).toBe('Deck.pptx');
    expect(params[3]).toBe('presentation');
    expect(Buffer.compare(params[4], converted)).toBe(0);
  });

  it('accepts the legacy .ppt format', async () => {
    convertToPdf.mockResolvedValueOnce(Buffer.from('%PDF-1.4'));
    pool.query
      .mockResolvedValueOnce({ rows: [{ id: 7 }] })
      .mockResolvedValueOnce({ rows: [stored] });

    const res = await upload('old.ppt', PPT);

    expect(res.status).toBe(201);
    expect(convertToPdf).toHaveBeenCalledWith(expect.any(Buffer), 'ppt');
  });

  it('keeps only the last path segment of the file name', async () => {
    pool.query
      .mockResolvedValueOnce({ rows: [{ id: 7 }] })
      .mockResolvedValueOnce({ rows: [stored] });

    await upload('C:\\Users\\me\\..\\evil/Notes.pdf', PDF);

    expect(pool.query.mock.calls[1][1][2]).toBe('Notes.pdf');
  });

  it('rejects other file types', async () => {
    const res = await upload('virus.exe', PDF);

    expect(res.status).toBe(415);
    expect(pool.query).not.toHaveBeenCalled();
  });

  it('rejects a file whose content does not match its extension', async () => {
    const pdf = await upload('fake.pdf', Buffer.from('just some text'));
    const pptx = await upload('fake.pptx', PDF);

    expect(pdf.status).toBe(415);
    expect(pptx.status).toBe(415);
    expect(convertToPdf).not.toHaveBeenCalled();
    expect(pool.query).not.toHaveBeenCalled();
  });

  it('rejects an empty upload and a missing name', async () => {
    const empty = await upload('a.pdf', Buffer.alloc(0));
    const unnamed = await upload('', PDF);

    expect(empty.status).toBe(400);
    expect(unnamed.status).toBe(400);
  });

  it('returns 404 for a lesson that does not exist', async () => {
    pool.query.mockResolvedValueOnce({ rows: [] });

    const res = await upload('a.pdf', PDF);

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'Lesson not found.' });
  });

  it('passes on a conversion failure with its message', async () => {
    convertToPdf.mockRejectedValueOnce(new ConversionError("Couldn't convert"));
    pool.query.mockResolvedValueOnce({ rows: [{ id: 7 }] });

    const res = await upload('Deck.pptx', PPTX);

    expect(res.status).toBe(422);
    expect(res.body).toEqual({ error: "Couldn't convert" });
    expect(pool.query).toHaveBeenCalledTimes(1);
  });

  it('answers 501 when LibreOffice is not installed', async () => {
    convertToPdf.mockRejectedValueOnce(
      new ConversionError('Not available here', { unavailable: true }),
    );
    pool.query.mockResolvedValueOnce({ rows: [{ id: 7 }] });

    const res = await upload('Deck.pptx', PPTX);

    expect(res.status).toBe(501);
  });
});

describe('GET /api/attachments/:id/file', () => {
  const row = (published) => ({
    content: PDF,
    title: 'Week 1 "notes"',
    published,
  });

  it('sends the PDF to a student of a published module', async () => {
    pool.query.mockResolvedValueOnce({ rows: [row(true)] });

    const res = await request(app).get('/api/attachments/9/file');

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('application/pdf');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['content-disposition']).toContain(
      "filename*=UTF-8''Week%201%20%22notes%22.pdf",
    );
    expect(Buffer.compare(res.body, PDF)).toBe(0);
  });

  it("hides a draft module's document from students but not admins", async () => {
    pool.query.mockResolvedValue({ rows: [row(false)] });

    const student = await request(app).get('/api/attachments/9/file');
    const admin = await request(app).get('/api/attachments/9/file').set(ADMIN);

    expect(student.status).toBe(404);
    expect(admin.status).toBe(200);
  });

  it('returns 404 for a missing or malformed id', async () => {
    pool.query.mockResolvedValueOnce({ rows: [] });

    const missing = await request(app).get('/api/attachments/9/file');
    const junk = await request(app).get('/api/attachments/abc/file');

    expect(missing.status).toBe(404);
    expect(junk.status).toBe(404);
    expect(pool.query).toHaveBeenCalledTimes(1);
  });
});

describe('PATCH /api/attachments/:id', () => {
  it('renames for an admin and refuses a student', async () => {
    pool.query.mockResolvedValueOnce({ rows: [{ ...stored, title: 'New' }] });

    const ok = await request(app)
      .patch('/api/attachments/9')
      .set(ADMIN)
      .send({ title: '  New ' });
    const denied = await request(app)
      .patch('/api/attachments/9')
      .send({ title: 'New' });

    expect(ok.status).toBe(200);
    expect(pool.query.mock.calls[0][1]).toEqual(['New', 9]);
    expect(denied.status).toBe(403);
  });

  it('rejects a blank title', async () => {
    const res = await request(app)
      .patch('/api/attachments/9')
      .set(ADMIN)
      .send({ title: '   ' });

    expect(res.status).toBe(400);
    expect(pool.query).not.toHaveBeenCalled();
  });

  it('returns 404 when the document is gone', async () => {
    pool.query.mockResolvedValueOnce({ rows: [] });

    const res = await request(app)
      .patch('/api/attachments/9')
      .set(ADMIN)
      .send({ title: 'x' });

    expect(res.status).toBe(404);
  });
});

describe('DELETE /api/attachments/:id', () => {
  it('deletes for an admin', async () => {
    pool.query.mockResolvedValueOnce({ rowCount: 1 });

    const res = await request(app).delete('/api/attachments/9').set(ADMIN);

    expect(res.status).toBe(204);
  });

  it('refuses a student and 404s for a missing document', async () => {
    const denied = await request(app).delete('/api/attachments/9');
    pool.query.mockResolvedValueOnce({ rowCount: 0 });
    const missing = await request(app).delete('/api/attachments/9').set(ADMIN);

    expect(denied.status).toBe(403);
    expect(missing.status).toBe(404);
  });
});

describe('GET /api/modules/:id with documents', () => {
  it("nests each lesson's documents under that lesson", async () => {
    pool.query
      .mockResolvedValueOnce({ rows: [{ id: 3, published: true }] })
      .mockResolvedValueOnce({ rows: [{ id: 7 }, { id: 8 }] })
      .mockResolvedValueOnce({ rows: [{ id: 1, lesson_id: 8 }] });

    const res = await request(app).get('/api/modules/3');

    expect(res.body.lessons).toEqual([
      { id: 7, attachments: [] },
      { id: 8, attachments: [{ id: 1, lesson_id: 8 }] },
    ]);
    // The file itself must never ride along in the module payload.
    expect(pool.query.mock.calls[2][0]).not.toMatch(/\bcontent\b/);
  });
});
