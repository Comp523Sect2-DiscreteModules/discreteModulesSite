import { normalizeOnyen } from './auth.js';

/**
 * Splits SUPER_ADMIN_ONYENS ("kristtor, someoneelse") into valid Onyens.
 * Anything that isn't a valid Onyen is skipped and reported.
 */
export function parseOnyens(value) {
  const valid = [];
  const skipped = [];
  for (const part of String(value ?? '').split(/[\s,;]+/)) {
    if (!part) continue;
    const onyen = normalizeOnyen(part);
    if (!onyen) skipped.push(part);
    else if (!valid.includes(onyen)) valid.push(onyen);
  }
  return { valid, skipped };
}

/**
 * Creates the first super admin(s) from SUPER_ADMIN_ONYENS.
 *
 * It only acts while the app has NO active super admin. After that, roles are
 * managed in the app by super admins, and this variable is ignored, so a
 * super admin who is later demoted doesn't come back on the next restart. If
 * everyone is ever locked out, set the variable again and restart.
 *
 * @param db anything with a pg-style query(sql, params) method
 * @returns the Onyens that were promoted (empty if nothing was done)
 */
export async function bootstrapSuperAdmins(db, value) {
  const { valid, skipped } = parseOnyens(value);
  if (skipped.length > 0) {
    console.warn(
      `SUPER_ADMIN_ONYENS: ignoring invalid Onyen(s): ${skipped.join(', ')}`,
    );
  }
  if (valid.length === 0) return [];

  const existing = await db.query(
    "SELECT 1 FROM users WHERE role = 'super_admin' AND active = true LIMIT 1",
  );
  if (existing.rows.length > 0) return [];

  for (const onyen of valid) {
    await db.query(
      `INSERT INTO users (onyen, role, active) VALUES ($1, 'super_admin', true)
       ON CONFLICT (onyen) DO UPDATE SET role = 'super_admin', active = true`,
      [onyen],
    );
  }
  return valid;
}
