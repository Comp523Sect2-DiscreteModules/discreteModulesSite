import { timingSafeEqual } from 'crypto';

import { pool } from './db.js';
import { asyncHandler } from './asyncHandler.js';

// Who is making this request?
//
// In production every request reaches this app through the UNC Shibboleth
// proxy pod. The proxy sends users to UNC login, then forwards the request
// with the person's Onyen in the `uid` header and a `shib-spoof-check` header
// holding a shared secret (SHIB_SPOOFKEY). Headers are not trustworthy on
// their own, since anyone who can reach this app directly could send a fake
// `uid`, so a request only counts if its spoof-check value matches the secret.
//
// There is no session of our own: the Shibboleth session is the only one, and
// the user's ROLE is read from the database on every request, so a role change
// takes effect immediately.
//
// Local development has no Shibboleth, so AUTH_MODE=dev signs everyone in as
// DEV_ONYEN (or the x-dev-onyen header). That mode refuses to run when
// NODE_ENV=production.

const ONYEN_PATTERN = /^[a-z0-9]{1,32}$/;

// Don't write last_login_at on every request, only when it is this stale.
const LOGIN_REFRESH_MINUTES = 15;

/** Lowercases and validates an Onyen. Returns null if it isn't one. */
export function normalizeOnyen(value) {
  if (typeof value !== 'string') return null;
  const onyen = value.trim().toLowerCase();
  return ONYEN_PATTERN.test(onyen) ? onyen : null;
}

export function authMode() {
  return process.env.AUTH_MODE === 'dev' ? 'dev' : 'shibboleth';
}

/** Returns a description of what is wrong with the auth settings, or null. */
export function checkAuthConfig() {
  if (authMode() === 'dev') {
    return process.env.NODE_ENV === 'production'
      ? 'AUTH_MODE=dev is not allowed when NODE_ENV=production.'
      : null;
  }
  return process.env.SHIB_SPOOFKEY
    ? null
    : 'SHIB_SPOOFKEY is not set. Set it (from the shibboleth-token secret) ' +
        'or use AUTH_MODE=dev for local development.';
}

function safeEqual(a, b) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

/** Works out the Onyen for this request, or why it can't be trusted. */
function identify(req) {
  if (authMode() === 'dev') {
    const onyen = normalizeOnyen(
      req.get('x-dev-onyen') ?? process.env.DEV_ONYEN ?? 'devuser',
    );
    return onyen
      ? { onyen }
      : { status: 401, error: 'DEV_ONYEN is not a valid Onyen.' };
  }

  const received = req.get('shib-spoof-check');
  if (!received || !safeEqual(received, process.env.SHIB_SPOOFKEY)) {
    // Log sizes only, never the values, to make a misconfiguration debuggable.
    console.warn(
      'Rejected a request without a valid shib-spoof-check ' +
        `(header ${received ? `present, ${received.length} chars` : 'missing'}; ` +
        `expected ${process.env.SHIB_SPOOFKEY.length} chars).`,
    );
    return { status: 401, error: 'Authentication failed.' };
  }

  const onyen = normalizeOnyen(req.get('uid'));
  return onyen ? { onyen } : { status: 401, error: 'Authentication failed.' };
}

/** Finds this Onyen's account, creating a student account on first sight. */
async function findOrCreateUser(onyen) {
  const { rows } = await pool.query(
    `SELECT id, onyen, role, active,
            (last_login_at IS NULL
              OR last_login_at < now() - interval '${LOGIN_REFRESH_MINUTES} minutes') AS stale
     FROM users WHERE onyen = $1`,
    [onyen],
  );

  if (rows[0]) {
    if (rows[0].stale) {
      await pool.query('UPDATE users SET last_login_at = now() WHERE id = $1', [
        rows[0].id,
      ]);
    }
    return rows[0];
  }

  // First sign-in. ON CONFLICT covers two first requests racing each other.
  const created = await pool.query(
    `INSERT INTO users (onyen, last_login_at) VALUES ($1, now())
     ON CONFLICT (onyen) DO UPDATE SET last_login_at = now()
     RETURNING id, onyen, role, active`,
    [onyen],
  );
  return created.rows[0];
}

/**
 * Express middleware for everything under /api (except the health check).
 * Sets req.user = { id, onyen, role } or responds with 401/403/500.
 */
export const authenticate = asyncHandler(async (req, res, next) => {
  const configError = checkAuthConfig();
  if (configError) {
    console.error(`Auth misconfigured: ${configError}`);
    return res
      .status(500)
      .json({ error: 'Authentication is not configured on the server.' });
  }

  const identity = identify(req);
  if (identity.error) {
    return res.status(identity.status).json({ error: identity.error });
  }

  const user = await findOrCreateUser(identity.onyen);
  if (!user.active) {
    return res
      .status(403)
      .json({ error: 'This account has been deactivated.' });
  }

  req.user = { id: user.id, onyen: user.onyen, role: user.role };
  next();
});
