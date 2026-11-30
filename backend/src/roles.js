// Roles are ordered: a super admin can do everything an admin can, and an
// admin everything a student can. Authorization checks always ask "is this
// user AT LEAST this role", so adding a role later means one new line here.
export const ROLES = ['student', 'admin', 'super_admin'];

const RANK = { student: 1, admin: 2, super_admin: 3 };

const DENIED_MESSAGE = {
  student: 'Sign in required.',
  admin: 'Admin access required.',
  super_admin: 'Super admin access required.',
};

// Own-property checks on purpose: `'toString' in RANK` is true, and a role
// must never be satisfied by something inherited from Object.prototype.
export function isRole(value) {
  return typeof value === 'string' && Object.hasOwn(RANK, value);
}

/** True if `user` (as set by authenticate) has at least the `minimum` role. */
export function hasRole(user, minimum) {
  const rank = isRole(user?.role) ? RANK[user.role] : 0;
  return rank >= RANK[minimum];
}

/** Express middleware: 403 unless req.user has at least the `minimum` role. */
export function requireRole(minimum) {
  return (req, res, next) => {
    if (!hasRole(req.user, minimum)) {
      return res.status(403).json({ error: DENIED_MESSAGE[minimum] });
    }
    next();
  };
}
