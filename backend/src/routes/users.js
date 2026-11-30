import { Router } from 'express';
import { pool } from '../db.js';
import { asyncHandler } from '../asyncHandler.js';
import { normalizeOnyen } from '../auth.js';
import { ROLES, isRole, requireRole } from '../roles.js';

// Super-admin-only user management. Nobody else can see or change roles.
const router = Router();
router.use(requireRole('super_admin'));

const USER_COLUMNS = `u.id, u.onyen, u.role, u.active, u.created_at,
  u.last_login_at, u.role_changed_at, c.onyen AS role_changed_by`;

// GET /api/users -> everyone with an account, highest role first
router.get(
  '/',
  asyncHandler(async (_req, res) => {
    const { rows } = await pool.query(
      `SELECT ${USER_COLUMNS}
       FROM users u LEFT JOIN users c ON c.id = u.role_changed_by
       ORDER BY CASE u.role WHEN 'super_admin' THEN 0 WHEN 'admin' THEN 1 ELSE 2 END,
                u.onyen`,
    );
    res.json(rows);
  }),
);

// POST /api/users { onyen, role } -> add someone before they have ever signed
// in (for example to make a new admin). They keep this role when they arrive.
router.post(
  '/',
  asyncHandler(async (req, res) => {
    const onyen = normalizeOnyen(req.body?.onyen);
    if (!onyen) {
      return res
        .status(400)
        .json({ error: 'Enter a valid Onyen (letters and numbers only).' });
    }

    const role = req.body?.role ?? 'student';
    if (!isRole(role)) {
      return res
        .status(400)
        .json({ error: `role must be one of: ${ROLES.join(', ')}.` });
    }

    const { rows } = await pool.query(
      `INSERT INTO users (onyen, role, role_changed_by, role_changed_at)
       VALUES ($1, $2::text, $3, CASE WHEN $2::text = 'student' THEN NULL ELSE now() END)
       ON CONFLICT (onyen) DO NOTHING
       RETURNING id, onyen, role, active`,
      [onyen, role, req.user.id],
    );

    if (!rows[0]) {
      return res.status(409).json({
        error: `${onyen} already has an account. Change their role from the list.`,
      });
    }
    res.status(201).json(rows[0]);
  }),
);

// PATCH /api/users/:id { role?, active? } -> change a role or (de)activate.
//
// Guardrails: you can't change yourself, and the app can never be left
// without an active super admin. Both checks and the update run in one
// transaction with the affected rows locked, so two super admins demoting
// each other at the same moment can't strand the app.
router.patch(
  '/:id',
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const { role, active } = req.body ?? {};

    if (!Number.isInteger(id) || id < 1) {
      return res.status(404).json({ error: 'User not found.' });
    }
    if (role === undefined && active === undefined) {
      return res.status(400).json({ error: 'Send a role or active value.' });
    }
    if (role !== undefined && !isRole(role)) {
      return res
        .status(400)
        .json({ error: `role must be one of: ${ROLES.join(', ')}.` });
    }
    if (active !== undefined && typeof active !== 'boolean') {
      return res.status(400).json({ error: 'active must be true or false.' });
    }
    if (id === req.user.id) {
      return res
        .status(400)
        .json({ error: "You can't change your own role or status." });
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      const found = await client.query(
        'SELECT id, role, active FROM users WHERE id = $1 FOR UPDATE',
        [id],
      );
      const target = found.rows[0];
      if (!target) {
        await client.query('ROLLBACK');
        return res.status(404).json({ error: 'User not found.' });
      }

      const newRole = role ?? target.role;
      const newActive = active ?? target.active;

      const losesSuperAdmin =
        target.role === 'super_admin' &&
        target.active &&
        (newRole !== 'super_admin' || !newActive);
      if (losesSuperAdmin) {
        const others = await client.query(
          `SELECT id FROM users
           WHERE role = 'super_admin' AND active = true AND id <> $1
           FOR UPDATE`,
          [id],
        );
        if (others.rows.length === 0) {
          await client.query('ROLLBACK');
          return res
            .status(400)
            .json({ error: 'There must be at least one active super admin.' });
        }
      }

      const updated = await client.query(
        `UPDATE users
         SET role = $2::text,
             active = $3,
             role_changed_by = CASE WHEN $2::text <> role THEN $4 ELSE role_changed_by END,
             role_changed_at = CASE WHEN $2::text <> role THEN now() ELSE role_changed_at END
         WHERE id = $1
         RETURNING id, onyen, role, active`,
        [id, newRole, newActive, req.user.id],
      );

      await client.query('COMMIT');
      res.json(updated.rows[0]);
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }),
);

export default router;
