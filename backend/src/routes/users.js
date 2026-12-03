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

const LAST_SUPER_ADMIN = 'There must be at least one active super admin.';

const parseId = (value) => {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
};

// Runs `change` on one user inside a transaction, with that user's row locked.
// `change` returns { status, body }; anything 400 or above is rolled back.
async function withLockedUser(id, change) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const found = await client.query(
      'SELECT id, role, active FROM users WHERE id = $1 FOR UPDATE',
      [id],
    );
    const result = found.rows[0]
      ? await change(client, found.rows[0])
      : { status: 404, body: { error: 'User not found.' } };

    await client.query(result.status < 400 ? 'COMMIT' : 'ROLLBACK');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

// True if `target` is the only active super admin. The other super admins' rows
// are locked too, so two of them removing each other at the same moment can't
// strand the app.
async function isLastSuperAdmin(client, target) {
  if (target.role !== 'super_admin' || !target.active) return false;
  const others = await client.query(
    `SELECT id FROM users
     WHERE role = 'super_admin' AND active = true AND id <> $1
     FOR UPDATE`,
    [target.id],
  );
  return others.rows.length === 0;
}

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
// without an active super admin.
router.patch(
  '/:id',
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    const { role, active } = req.body ?? {};

    if (!id) {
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

    const { status, body } = await withLockedUser(
      id,
      async (client, target) => {
        const newRole = role ?? target.role;
        const newActive = active ?? target.active;

        const losesSuperAdmin = newRole !== 'super_admin' || !newActive;
        if (losesSuperAdmin && (await isLastSuperAdmin(client, target))) {
          return { status: 400, body: { error: LAST_SUPER_ADMIN } };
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
        return { status: 200, body: updated.rows[0] };
      },
    );
    res.status(status).json(body);
  }),
);

// DELETE /api/users/:id -> remove an account for good. Same guardrails as above.
//
// This is not a way to keep someone out: if they sign in again they get a new
// student account. Deactivate for that. Documents they uploaded and roles they
// granted stay; the database just forgets who did it (ON DELETE SET NULL).
router.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    if (!id) {
      return res.status(404).json({ error: 'User not found.' });
    }
    if (id === req.user.id) {
      return res
        .status(400)
        .json({ error: "You can't delete your own account." });
    }

    const { status, body } = await withLockedUser(
      id,
      async (client, target) => {
        if (await isLastSuperAdmin(client, target)) {
          return { status: 400, body: { error: LAST_SUPER_ADMIN } };
        }
        await client.query('DELETE FROM users WHERE id = $1', [id]);
        return { status: 204 };
      },
    );

    if (status === 204) return res.status(204).end();
    res.status(status).json(body);
  }),
);

export default router;
