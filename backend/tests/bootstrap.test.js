import { describe, it, expect, vi, beforeEach } from 'vitest';
import { bootstrapSuperAdmins, parseOnyens } from '../src/bootstrap.js';

describe('parseOnyens', () => {
  it('splits on commas, spaces and semicolons, lowercases, and de-duplicates', () => {
    expect(parseOnyens('KristTor, other;third  other')).toEqual({
      valid: ['kristtor', 'other', 'third'],
      skipped: [],
    });
  });

  it('reports invalid entries instead of using them', () => {
    expect(parseOnyens('good, bad!, also@bad')).toEqual({
      valid: ['good'],
      skipped: ['bad!', 'also@bad'],
    });
  });

  it.each([undefined, null, '', '  ,  '])('treats %j as empty', (value) => {
    expect(parseOnyens(value)).toEqual({ valid: [], skipped: [] });
  });
});

describe('bootstrapSuperAdmins', () => {
  let db;
  beforeEach(() => {
    db = { query: vi.fn() };
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  it('promotes the listed Onyens when the app has no super admin', async () => {
    db.query.mockResolvedValueOnce({ rows: [] }).mockResolvedValue({});

    const promoted = await bootstrapSuperAdmins(db, 'kristtor, other');

    expect(promoted).toEqual(['kristtor', 'other']);
    expect(db.query).toHaveBeenCalledTimes(3); // the check + one upsert each
    expect(db.query.mock.calls[1][1]).toEqual(['kristtor']);
    expect(db.query.mock.calls[2][1]).toEqual(['other']);
  });

  it('does nothing once a super admin exists (so demotions stick)', async () => {
    db.query.mockResolvedValueOnce({ rows: [{ '?column?': 1 }] });

    const promoted = await bootstrapSuperAdmins(db, 'kristtor');

    expect(promoted).toEqual([]);
    expect(db.query).toHaveBeenCalledTimes(1);
  });

  it('does not even query the database when the variable is empty', async () => {
    expect(await bootstrapSuperAdmins(db, '')).toEqual([]);
    expect(await bootstrapSuperAdmins(db, undefined)).toEqual([]);
    expect(db.query).not.toHaveBeenCalled();
  });

  it('warns about invalid entries but still promotes the valid ones', async () => {
    db.query.mockResolvedValueOnce({ rows: [] }).mockResolvedValue({});

    const promoted = await bootstrapSuperAdmins(db, 'good, bad!');

    expect(promoted).toEqual(['good']);
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('bad!'));
  });
});
