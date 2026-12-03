import { Router } from 'express';
import express from 'express';
import { pool } from '../db.js';
import { requireAdmin } from '../requireAdmin.js';
import { hasRole } from '../roles.js';
import { asyncHandler } from '../asyncHandler.js';
import { convertToPdf, ConversionError } from '../convertToPdf.js';

const router = Router();

// Everything about an attachment except the file itself, which is big and is
// only sent by the /file route.
export const ATTACHMENT_COLUMNS =
  'id, lesson_id, title, original_name, source_type, size_bytes, order_index, created_at';

export const MAX_UPLOAD_MB = Number(process.env.MAX_UPLOAD_MB) || 25;
const MAX_UPLOAD_BYTES = MAX_UPLOAD_MB * 1024 * 1024;
const MAX_TITLE_LENGTH = 200;

// What an admin may upload, keyed by file extension. `magic` is how the file
// must start: the extension is only a hint, so the content has to agree.
const ZIP = [0x50, 0x4b, 0x03, 0x04];
const OLE = [0xd0, 0xcf, 0x11, 0xe0];
const FILE_TYPES = {
  pdf: { sourceType: 'pdf' },
  pptx: { sourceType: 'presentation', magic: ZIP },
  ppsx: { sourceType: 'presentation', magic: ZIP },
  ppt: { sourceType: 'presentation', magic: OLE },
};

const startsWith = (buffer, bytes) => bytes.every((b, i) => buffer[i] === b);
// PDF readers accept the header anywhere in the first kilobyte.
const looksLikePdf = (buffer) =>
  buffer.subarray(0, 1024).includes('%PDF-', 0, 'latin1');

function parseId(value) {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
}

// A file name is untrusted text from the browser: keep only its last path
// segment and strip control characters.
function cleanName(raw) {
  const last = String(raw ?? '')
    .split(/[\\/]/)
    .pop();
  // eslint-disable-next-line no-control-regex
  return last.replace(/[\u0000-\u001f\u007f]/g, '').trim();
}

const withoutExtension = (name) => name.replace(/\.[^.]*$/, '') || name;

// POST /api/lessons/:lessonId/attachments?name=deck.pptx  (admin only)
// The request body is the raw file (not multipart), so no upload library is
// needed. PDFs are stored as they are; PowerPoints are converted to PDF first.
router.post(
  '/lessons/:lessonId/attachments',
  requireAdmin,
  express.raw({ type: () => true, limit: MAX_UPLOAD_BYTES }),
  asyncHandler(async (req, res) => {
    const lessonId = parseId(req.params.lessonId);
    if (!lessonId) {
      return res.status(404).json({ error: 'Lesson not found.' });
    }

    const originalName = cleanName(req.query.name);
    if (!originalName) {
      return res.status(400).json({ error: 'The file needs a name.' });
    }
    if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
      return res.status(400).json({ error: 'That file is empty.' });
    }

    const extension = originalName.split('.').pop().toLowerCase();
    const type = Object.hasOwn(FILE_TYPES, extension)
      ? FILE_TYPES[extension]
      : null;
    if (!type) {
      return res.status(415).json({
        error:
          'Only PDF and PowerPoint (.pptx, .ppsx, .ppt) files can be added.',
      });
    }
    const valid = type.magic
      ? startsWith(req.body, type.magic)
      : looksLikePdf(req.body);
    if (!valid) {
      return res.status(415).json({
        error: `That file isn't a real .${extension} file. It may be damaged or have the wrong extension.`,
      });
    }

    const lesson = await pool.query('SELECT id FROM lessons WHERE id = $1', [
      lessonId,
    ]);
    if (!lesson.rows[0]) {
      return res.status(404).json({ error: 'Lesson not found.' });
    }

    let pdf = req.body;
    if (type.sourceType === 'presentation') {
      try {
        pdf = await convertToPdf(req.body, extension);
      } catch (err) {
        if (err instanceof ConversionError) {
          return res.status(err.unavailable ? 501 : 422).json({
            error: err.message,
          });
        }
        throw err;
      }
      if (pdf.length > MAX_UPLOAD_BYTES) {
        return res.status(413).json({
          error: `That presentation is too large once converted (limit ${MAX_UPLOAD_MB} MB).`,
        });
      }
    }

    const { rows } = await pool.query(
      `INSERT INTO lesson_attachments
         (lesson_id, title, original_name, source_type, content, size_bytes,
          order_index, created_by)
       VALUES ($1, $2, $3, $4, $5, $6,
         (SELECT COALESCE(MAX(order_index), 0) + 1
            FROM lesson_attachments WHERE lesson_id = $1),
         $7)
       RETURNING ${ATTACHMENT_COLUMNS}`,
      [
        lessonId,
        withoutExtension(originalName).slice(0, MAX_TITLE_LENGTH),
        originalName.slice(0, 255),
        type.sourceType,
        pdf,
        pdf.length,
        req.user?.id ?? null,
      ],
    );

    res.status(201).json(rows[0]);
  }),
);

// GET /api/attachments/:id/file -> the PDF. Students can only read documents
// in published modules; admins can read drafts too.
router.get(
  '/attachments/:id/file',
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    if (!id) return res.status(404).json({ error: 'Document not found.' });

    const { rows } = await pool.query(
      `SELECT a.content, a.title, m.published
         FROM lesson_attachments a
         JOIN lessons l ON l.id = a.lesson_id
         JOIN modules m ON m.id = l.module_id
        WHERE a.id = $1`,
      [id],
    );
    const row = rows[0];
    if (!row || (!row.published && !hasRole(req.user, 'admin'))) {
      return res.status(404).json({ error: 'Document not found.' });
    }

    // Titles can hold any characters, so use the RFC 5987 form for the name.
    const fileName = encodeURIComponent(`${row.title}.pdf`);
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Length': row.content.length,
      'Content-Disposition': `inline; filename*=UTF-8''${fileName}`,
      // Only ever shown through the viewer: never let a browser guess the type
      // or run anything from the file if it is opened directly.
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'Cache-Control': 'private, max-age=300',
    });
    res.send(row.content);
  }),
);

// PUT /api/lessons/:lessonId/attachments/order  (admin only) -> set the order
// the lesson's documents appear in. Body: { ids: [5, 4] } listing EVERY
// document of the lesson in the new order.
router.put(
  '/lessons/:lessonId/attachments/order',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const lessonId = parseId(req.params.lessonId);
    const { ids } = req.body ?? {};

    if (
      !Array.isArray(ids) ||
      !ids.every((n) => Number.isInteger(n) && n > 0) ||
      new Set(ids).size !== ids.length
    ) {
      return res
        .status(400)
        .json({ error: 'ids must be a list of unique document ids.' });
    }

    const { rows: existing } = lessonId
      ? await pool.query(
          'SELECT id FROM lesson_attachments WHERE lesson_id = $1',
          [lessonId],
        )
      : { rows: [] };
    const known = new Set(existing.map((r) => r.id));
    if (ids.length !== known.size || !ids.every((n) => known.has(n))) {
      return res.status(409).json({
        error:
          "This lesson's documents changed since you loaded it. Refresh and try again.",
      });
    }

    // One statement, so the new order is applied all at once or not at all.
    await pool.query(
      `UPDATE lesson_attachments a
       SET order_index = v.position
       FROM unnest($1::int[]) WITH ORDINALITY AS v(id, position)
       WHERE a.id = v.id AND a.lesson_id = $2`,
      [ids, lessonId],
    );

    const { rows } = await pool.query(
      `SELECT ${ATTACHMENT_COLUMNS} FROM lesson_attachments
       WHERE lesson_id = $1 ORDER BY order_index, id`,
      [lessonId],
    );
    res.json(rows);
  }),
);

// PATCH /api/attachments/:id  (admin only) -> rename
router.patch(
  '/attachments/:id',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    const title =
      typeof req.body?.title === 'string' ? req.body.title.trim() : '';
    if (!title || title.length > MAX_TITLE_LENGTH) {
      return res.status(400).json({
        error: `A title is required (up to ${MAX_TITLE_LENGTH} characters).`,
      });
    }

    const { rows } = id
      ? await pool.query(
          `UPDATE lesson_attachments SET title = $1 WHERE id = $2
           RETURNING ${ATTACHMENT_COLUMNS}`,
          [title, id],
        )
      : { rows: [] };
    if (!rows[0]) return res.status(404).json({ error: 'Document not found.' });
    res.json(rows[0]);
  }),
);

// DELETE /api/attachments/:id  (admin only)
router.delete(
  '/attachments/:id',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    const { rowCount } = id
      ? await pool.query('DELETE FROM lesson_attachments WHERE id = $1', [id])
      : { rowCount: 0 };
    if (rowCount === 0) {
      return res.status(404).json({ error: 'Document not found.' });
    }
    res.status(204).end();
  }),
);

export default router;
