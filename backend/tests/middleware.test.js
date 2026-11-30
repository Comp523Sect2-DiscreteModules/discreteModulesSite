import { describe, it, expect, vi } from 'vitest';
import { requireAdmin } from '../src/requireAdmin.js';
import { asyncHandler } from '../src/asyncHandler.js';
import { hasRole, isRole, requireRole } from '../src/roles.js';

function mockRes() {
  const res = {};
  res.status = vi.fn(() => res);
  res.json = vi.fn(() => res);
  return res;
}

describe('requireAdmin', () => {
  // BU-07
  it('returns 403 and does not continue for a student', () => {
    const res = mockRes();
    const next = vi.fn();

    requireAdmin({ user: { role: 'student' } }, res, next);

    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json).toHaveBeenCalledWith({ error: 'Admin access required.' });
    expect(next).not.toHaveBeenCalled();
  });

  it.each(['admin', 'super_admin'])('calls next() once for a %s', (role) => {
    const res = mockRes();
    const next = vi.fn();

    requireAdmin({ user: { role } }, res, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(res.status).not.toHaveBeenCalled();
  });

  it('returns 403 when nobody is signed in', () => {
    const res = mockRes();
    const next = vi.fn();

    requireAdmin({}, res, next);

    expect(res.status).toHaveBeenCalledWith(403);
    expect(next).not.toHaveBeenCalled();
  });
});

describe('roles', () => {
  it.each([
    ['student', 'student', true],
    ['student', 'admin', false],
    ['student', 'super_admin', false],
    ['admin', 'student', true],
    ['admin', 'admin', true],
    ['admin', 'super_admin', false],
    ['super_admin', 'student', true],
    ['super_admin', 'admin', true],
    ['super_admin', 'super_admin', true],
  ])('hasRole(%s, at least %s) is %s', (role, minimum, expected) => {
    expect(hasRole({ role }, minimum)).toBe(expected);
  });

  it('never grants a role to a missing user or an unknown role', () => {
    expect(hasRole(undefined, 'student')).toBe(false);
    expect(hasRole({ role: 'root' }, 'student')).toBe(false);
    expect(hasRole({ role: 'ADMIN' }, 'admin')).toBe(false);
  });

  it('recognizes only the three real roles', () => {
    expect(isRole('student')).toBe(true);
    expect(isRole('admin')).toBe(true);
    expect(isRole('super_admin')).toBe(true);
    expect(isRole('root')).toBe(false);
    expect(isRole('toString')).toBe(false);
    expect(isRole(undefined)).toBe(false);
  });

  it('requireRole("super_admin") blocks admins with its own message', () => {
    const res = mockRes();
    const next = vi.fn();

    requireRole('super_admin')({ user: { role: 'admin' } }, res, next);

    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json).toHaveBeenCalledWith({
      error: 'Super admin access required.',
    });
    expect(next).not.toHaveBeenCalled();
  });
});

describe('asyncHandler', () => {
  // BU-08
  it('passes a rejected promise to next(err) instead of leaving it unhandled', async () => {
    const boom = new Error('db is down');
    const next = vi.fn();

    asyncHandler(async () => {
      throw boom;
    })({}, {}, next);
    await new Promise((resolve) => setImmediate(resolve));

    expect(next).toHaveBeenCalledWith(boom);
  });

  it('does not call next() when the handler succeeds', async () => {
    const next = vi.fn();

    asyncHandler(async () => {})({}, {}, next);
    await new Promise((resolve) => setImmediate(resolve));

    expect(next).not.toHaveBeenCalled();
  });
});
