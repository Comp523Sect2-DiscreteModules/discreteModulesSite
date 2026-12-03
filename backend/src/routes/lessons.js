import { Router } from 'express';
import { pool } from '../db.js';
import { requireAdmin } from '../requireAdmin.js';
import { asyncHandler } from '../asyncHandler.js';
import { normalizeVideoUrl } from '../videoUrl.js';

const router = Router();

// POST /api/lessons  (admin only) -> add a lesson to a module
router.post(
  '/',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const { module_id, title, content_md = '' } = req.body;

    if (!module_id || !title) {
      return res
        .status(400)
        .json({ error: 'module_id and title are required.' });
    }

    const video = normalizeVideoUrl(req.body.video_url);
    if (video.error) return res.status(400).json({ error: video.error });

    const { rows } = await pool.query(
      `INSERT INTO lessons (module_id, title, content_md, video_url, order_index)
     VALUES ($1, $2, $3, $4,
       (SELECT COALESCE(MAX(order_index), 0) + 1 FROM lessons WHERE module_id = $1))
     RETURNING *`,
      [module_id, title, content_md, video.value],
    );

    res.status(201).json(rows[0]);
  }),
);

// PUT /api/lessons/:id  (admin only) -> edit a lesson's content and video
//
// title and content_md use COALESCE, so omitting one leaves it unchanged (an
// empty content_md is a real value and clears the text). video_url must be
// removable, so it is only touched when the key is present in the request body
// (an empty string or null removes the video).
router.put(
  '/:id',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    const { title, content_md } = req.body;

    const updatesVideo = 'video_url' in req.body;
    let videoUrl = null;
    if (updatesVideo) {
      const result = normalizeVideoUrl(req.body.video_url);
      if (result.error) return res.status(400).json({ error: result.error });
      videoUrl = result.value;
    }

    const { rows } = await pool.query(
      `UPDATE lessons
     SET title = COALESCE($1, title),
         content_md = COALESCE($2, content_md),
         video_url = CASE WHEN $3::boolean THEN $4::text ELSE video_url END,
         updated_at = now()
     WHERE id = $5
     RETURNING *`,
      [title, content_md, updatesVideo, videoUrl, id],
    );

    if (!rows[0]) {
      return res.status(404).json({ error: 'Lesson not found.' });
    }
    res.json(rows[0]);
  }),
);

// The parts of a lesson an admin can put in any order. Students see them top
// to bottom; a lesson that was never reordered shows them in this order.
export const LESSON_SECTIONS = ['video', 'text', 'documents'];

// PUT /api/lessons/:id/order  (admin only) -> set the order of the lesson's
// video, text and documents. Body: { sections: ['text', 'video', 'documents'] }
// listing every section exactly once.
router.put(
  '/:id/order',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const { sections } = req.body;

    if (
      !Array.isArray(sections) ||
      sections.length !== LESSON_SECTIONS.length ||
      !LESSON_SECTIONS.every((s) => sections.includes(s))
    ) {
      return res.status(400).json({
        error: `sections must list each of ${LESSON_SECTIONS.join(', ')} exactly once.`,
      });
    }

    const { rows } = await pool.query(
      `UPDATE lessons SET section_order = $1::text[], updated_at = now()
       WHERE id = $2
       RETURNING *`,
      [sections, req.params.id],
    );

    if (!rows[0]) {
      return res.status(404).json({ error: 'Lesson not found.' });
    }
    res.json(rows[0]);
  }),
);

// DELETE /api/lessons/:id  (admin only) -> remove a lesson from its module
router.delete(
  '/:id',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const { rowCount } = await pool.query('DELETE FROM lessons WHERE id = $1', [
      req.params.id,
    ]);
    if (rowCount === 0) {
      return res.status(404).json({ error: 'Lesson not found.' });
    }
    res.status(204).end();
  }),
);

export default router;
