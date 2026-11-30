import { Router } from 'express';
import { pool } from '../db.js';
import { requireAdmin } from '../requireAdmin.js';
import { hasRole } from '../roles.js';
import { asyncHandler } from '../asyncHandler.js';
import { normalizeQuizFormUrl } from '../quizFormUrl.js';
import { ATTACHMENT_COLUMNS } from './attachments.js';

const router = Router();

// A slug is the module's URL-friendly name: lowercase letters and digits,
// with single hyphens between words (e.g. "set-theory").
const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

// GET /api/modules
// Students see only published modules; admins see everything so they can
// find and edit drafts too.
router.get(
  '/',
  asyncHandler(async (req, res) => {
    const query = hasRole(req.user, 'admin')
      ? 'SELECT * FROM modules ORDER BY order_index, id'
      : 'SELECT * FROM modules WHERE published = true ORDER BY order_index, id';
    const { rows } = await pool.query(query);
    res.json(rows);
  }),
);

// GET /api/modules/:id  -> module details plus its lessons
router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const { id } = req.params;

    const moduleResult = await pool.query(
      'SELECT * FROM modules WHERE id = $1',
      [id],
    );
    const moduleRow = moduleResult.rows[0];

    if (!moduleRow) {
      return res.status(404).json({ error: 'Module not found.' });
    }
    if (!moduleRow.published && !hasRole(req.user, 'admin')) {
      return res.status(404).json({ error: 'Module not found.' });
    }

    const lessonsResult = await pool.query(
      'SELECT * FROM lessons WHERE module_id = $1 ORDER BY order_index, id',
      [id],
    );

    // Each lesson's documents (PDFs and slides), without the files themselves:
    // the viewer downloads a file only when a student scrolls to it.
    const attachmentsResult = await pool.query(
      `SELECT ${ATTACHMENT_COLUMNS} FROM lesson_attachments
       WHERE lesson_id = ANY($1::int[]) ORDER BY order_index, id`,
      [lessonsResult.rows.map((lesson) => lesson.id)],
    );
    const lessons = lessonsResult.rows.map((lesson) => ({
      ...lesson,
      attachments: attachmentsResult.rows.filter(
        (a) => a.lesson_id === lesson.id,
      ),
    }));

    res.json({ ...moduleRow, lessons });
  }),
);

// POST /api/modules  (admin only) -> create a new module
router.post(
  '/',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const { slug, title, description = '', published = false } = req.body;

    if (!slug || !title) {
      return res.status(400).json({ error: 'slug and title are required.' });
    }

    const { rows } = await pool.query(
      `INSERT INTO modules (slug, title, description, published, order_index)
     VALUES ($1, $2, $3, $4, (SELECT COALESCE(MAX(order_index), 0) + 1 FROM modules))
     RETURNING *`,
      [slug, title, description, published],
    );

    res.status(201).json(rows[0]);
  }),
);

// PUT /api/modules/reorder  (admin only) -> set the display order.
// Body: { ids: [3, 1, 2] } listing EVERY module id in the new order. Must be
// registered before '/:id' so "reorder" isn't read as a module id.
router.put(
  '/reorder',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const { ids } = req.body;

    if (
      !Array.isArray(ids) ||
      !ids.every((n) => Number.isInteger(n) && n > 0) ||
      new Set(ids).size !== ids.length
    ) {
      return res
        .status(400)
        .json({ error: 'ids must be a list of unique module ids.' });
    }

    const { rows: existing } = await pool.query('SELECT id FROM modules');
    const known = new Set(existing.map((r) => r.id));
    if (ids.length !== known.size || !ids.every((n) => known.has(n))) {
      return res.status(409).json({
        error:
          'The module list changed since you loaded it. Refresh and try again.',
      });
    }

    // One statement, so the new order is applied all at once or not at all.
    await pool.query(
      `UPDATE modules m
       SET order_index = v.position
       FROM unnest($1::int[]) WITH ORDINALITY AS v(id, position)
       WHERE m.id = v.id`,
      [ids],
    );

    const { rows } = await pool.query(
      'SELECT * FROM modules ORDER BY order_index, id',
    );
    res.json(rows);
  }),
);

// PUT /api/modules/:id  (admin only) -> edit title/description/slug/published
// and the module's practice-quiz Google Form.
//
// Most fields use COALESCE, so omitting one leaves it unchanged. quiz_form_url
// is different: it must be possible to clear it, so it is only touched when the
// key is present in the request body (an empty string or null removes the quiz).
router.put(
  '/:id',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    const { title, description, published } = req.body;

    let slug = null;
    if (req.body.slug !== undefined) {
      slug = String(req.body.slug).trim();
      if (!SLUG_PATTERN.test(slug)) {
        return res.status(400).json({
          error:
            'A slug can only use lowercase letters, numbers and single hyphens.',
        });
      }
    }

    const updatesQuizForm = 'quiz_form_url' in req.body;
    let quizFormUrl = null;

    if (updatesQuizForm) {
      const result = normalizeQuizFormUrl(req.body.quiz_form_url);
      if (result.error) {
        return res.status(400).json({ error: result.error });
      }
      quizFormUrl = result.value;
    }

    let rows;
    try {
      ({ rows } = await pool.query(
        `UPDATE modules
     SET title = COALESCE($1, title),
         description = COALESCE($2, description),
         published = COALESCE($3, published),
         quiz_form_url = CASE WHEN $4::boolean THEN $5::text ELSE quiz_form_url END,
         slug = COALESCE($7, slug),
         updated_at = now()
     WHERE id = $6
     RETURNING *`,
        [title, description, published, updatesQuizForm, quizFormUrl, id, slug],
      ));
    } catch (err) {
      // 23505 = unique_violation: another module already has this slug.
      if (err.code === '23505') {
        return res
          .status(409)
          .json({ error: 'Another module already uses that slug.' });
      }
      throw err;
    }

    if (!rows[0]) {
      return res.status(404).json({ error: 'Module not found.' });
    }
    res.json(rows[0]);
  }),
);

// DELETE /api/modules/:id  (admin only) -> delete a module and, via the
// foreign key's ON DELETE CASCADE, all of its lessons.
router.delete(
  '/:id',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const { rowCount } = await pool.query('DELETE FROM modules WHERE id = $1', [
      req.params.id,
    ]);
    if (rowCount === 0) {
      return res.status(404).json({ error: 'Module not found.' });
    }
    res.status(204).end();
  }),
);

export default router;
