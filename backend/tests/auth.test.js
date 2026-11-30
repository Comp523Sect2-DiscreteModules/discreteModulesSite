import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import request from 'supertest';

// The real authenticate middleware, driven through the real app, with the
// database replaced by a stub whose query() each test programs.
vi.mock('../src/db.js', () => ({ pool: { query: vi.fn(), connect: vi.fn() } }));

const { pool } = await import('../src/db.js');
const { default: app } = await import('../src/app.js');
const { normalizeOnyen, checkAuthConfig } = await import('../src/auth.js');

// vitest.config.js sets SHIB_SPOOFKEY for the whole test run.
const KEY = process.env.SHIB_SPOOFKEY;
const shib = (uid, key = KEY) => ({ uid, 'shib-spoof-check': key });

const ACCOUNT = { id: 7, onyen: 'alice', role: 'student', active: true };

beforeEach(() => {
  pool.query.mockReset();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('authenticate: trusting the Shibboleth headers', () => {
  it('signs in a known user from uid + the spoof key', async () => {
    pool.query.mockResolvedValueOnce({ rows: [{ ...ACCOUNT, stale: false }] });

    const res = await request(app).get('/api/auth/me').set(shib('alice'));

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ onyen: 'alice', role: 'student' });
    expect(pool.query).toHaveBeenCalledTimes(1);
    expect(pool.query.mock.calls[0][1]).toEqual(['alice']);
  });

  it('takes the role from the database, never from the request', async () => {
    pool.query.mockResolvedValueOnce({
      rows: [{ ...ACCOUNT, role: 'admin', stale: false }],
    });

    const res = await request(app)
      .get('/api/auth/me')
      .set({ ...shib('alice'), 'x-user-role': 'student', role: 'student' });

    expect(res.body.role).toBe('admin');
  });

  it('lowercases the Onyen', async () => {
    pool.query.mockResolvedValueOnce({ rows: [{ ...ACCOUNT, stale: false }] });

    await request(app).get('/api/auth/me').set(shib('  ALICE '));

    expect(pool.query.mock.calls[0][1]).toEqual(['alice']);
  });

  it('creates a student account the first time someone signs in', async () => {
    pool.query
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ ...ACCOUNT, onyen: 'newbie' }] });

    const res = await request(app).get('/api/auth/me').set(shib('newbie'));

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ onyen: 'newbie', role: 'student' });
    const insert = pool.query.mock.calls[1];
    expect(insert[0]).toContain('INSERT INTO users');
    // Only the Onyen is supplied, so the column default makes them a student.
    expect(insert[1]).toEqual(['newbie']);
  });

  it('refreshes last_login_at only when it is stale', async () => {
    pool.query
      .mockResolvedValueOnce({ rows: [{ ...ACCOUNT, stale: true }] })
      .mockResolvedValueOnce({ rows: [] });

    await request(app).get('/api/auth/me').set(shib('alice'));

    expect(pool.query).toHaveBeenCalledTimes(2);
    expect(pool.query.mock.calls[1][0]).toContain(
      'UPDATE users SET last_login_at',
    );
  });

  it('returns 403 for a deactivated account', async () => {
    pool.query.mockResolvedValueOnce({
      rows: [{ ...ACCOUNT, active: false, stale: false }],
    });

    const res = await request(app).get('/api/auth/me').set(shib('alice'));

    expect(res.status).toBe(403);
    expect(res.body).toEqual({ error: 'This account has been deactivated.' });
  });
});

describe('authenticate: rejecting requests that did not come from Shibboleth', () => {
  it.each([
    ['no headers at all', {}],
    ['a uid but no spoof key', { uid: 'alice' }],
    ['a wrong spoof key', shib('alice', 'not-the-key')],
    ['a spoof key of the wrong length', shib('alice', KEY + 'x')],
    ['an empty spoof key', shib('alice', '')],
  ])('returns 401 for %s', async (_name, headers) => {
    const res = await request(app).get('/api/auth/me').set(headers);

    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: 'Authentication failed.' });
    expect(pool.query).not.toHaveBeenCalled();
  });

  it.each([
    ['a missing uid', undefined],
    ['an empty uid', ''],
    ['a multi-valued uid', 'alice;bob'],
    ['a uid with punctuation', "alice'--"],
    ['a uid that is too long', 'a'.repeat(33)],
  ])('returns 401 for a valid spoof key but %s', async (_name, uid) => {
    const headers = { 'shib-spoof-check': KEY };
    if (uid !== undefined) headers.uid = uid;

    const res = await request(app).get('/api/auth/me').set(headers);

    expect(res.status).toBe(401);
    expect(pool.query).not.toHaveBeenCalled();
  });

  it('protects every /api route, not just /api/auth/me', async () => {
    for (const url of ['/api/modules', '/api/users', '/api/nope']) {
      const res = await request(app).get(url);
      expect(res.status).toBe(401);
    }
    expect(pool.query).not.toHaveBeenCalled();
  });

  it('never logs the spoof key', async () => {
    await request(app).get('/api/auth/me').set(shib('alice', 'guess-guess'));

    const logged = JSON.stringify(console.warn.mock.calls);
    expect(logged).not.toContain(KEY);
    expect(logged).not.toContain('guess-guess');
  });

  it('keeps the health check public', async () => {
    const res = await request(app).get('/api/health');

    expect(res.status).toBe(200);
  });
});

describe('authenticate: misconfiguration fails closed', () => {
  it('returns 500 when SHIB_SPOOFKEY is not set', async () => {
    vi.stubEnv('SHIB_SPOOFKEY', '');

    const res = await request(app).get('/api/auth/me').set(shib('alice'));

    expect(res.status).toBe(500);
    expect(pool.query).not.toHaveBeenCalled();
  });

  it('refuses dev mode in production', async () => {
    vi.stubEnv('AUTH_MODE', 'dev');
    vi.stubEnv('NODE_ENV', 'production');

    const res = await request(app).get('/api/auth/me').set({ uid: 'alice' });

    expect(res.status).toBe(500);
    expect(checkAuthConfig()).toMatch(/not allowed/);
  });
});

describe('authenticate: AUTH_MODE=dev (local development)', () => {
  beforeEach(() => {
    vi.stubEnv('AUTH_MODE', 'dev');
    vi.stubEnv('NODE_ENV', 'development');
  });

  it('signs in as DEV_ONYEN with no Shibboleth headers', async () => {
    vi.stubEnv('DEV_ONYEN', 'someone');
    pool.query.mockResolvedValueOnce({
      rows: [{ ...ACCOUNT, onyen: 'someone', stale: false }],
    });

    const res = await request(app).get('/api/auth/me');

    expect(res.status).toBe(200);
    expect(pool.query.mock.calls[0][1]).toEqual(['someone']);
  });

  it('lets x-dev-onyen pick the account', async () => {
    pool.query.mockResolvedValueOnce({ rows: [{ ...ACCOUNT, stale: false }] });

    await request(app).get('/api/auth/me').set({ 'x-dev-onyen': 'Other' });

    expect(pool.query.mock.calls[0][1]).toEqual(['other']);
  });

  it('is only active when AUTH_MODE is exactly "dev"', async () => {
    vi.stubEnv('AUTH_MODE', 'DEV');

    const res = await request(app).get('/api/auth/me').set({ uid: 'alice' });

    expect(res.status).toBe(401);
  });
});

describe('normalizeOnyen', () => {
  it.each([
    ['kristtor', 'kristtor'],
    ['  KristTor  ', 'kristtor'],
    ['abc123', 'abc123'],
  ])('accepts %j as %j', (input, expected) => {
    expect(normalizeOnyen(input)).toBe(expected);
  });

  it.each(['', '   ', 'a b', 'a;b', 'a@unc.edu', 'ab-c', 'é', null, 5, {}])(
    'rejects %j',
    (input) => {
      expect(normalizeOnyen(input)).toBeNull();
    },
  );
});
