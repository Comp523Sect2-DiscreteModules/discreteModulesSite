import { describe, it, expect, vi, beforeEach } from 'vitest';
import { waitForDb } from '../src/waitForDb.js';
import { pool } from '../src/db.js';

const failure = (code) => Object.assign(new Error('boom'), { code });

describe('waitForDb', () => {
  let sleep;
  beforeEach(() => {
    sleep = vi.fn().mockResolvedValue();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  it('returns at once when the database answers', async () => {
    const check = vi.fn().mockResolvedValue();
    await waitForDb(check, { sleep });
    expect(check).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  it('keeps trying while the database is unreachable, with capped backoff', async () => {
    const check = vi
      .fn()
      .mockRejectedValueOnce(failure('ECONNREFUSED'))
      .mockRejectedValueOnce(failure('ENOTFOUND'))
      .mockRejectedValueOnce(failure('57P03')) // still starting up
      .mockRejectedValueOnce(failure(undefined)) // connection timeout
      .mockResolvedValue();
    await waitForDb(check, { sleep, initialDelayMs: 10, maxDelayMs: 40 });
    expect(check).toHaveBeenCalledTimes(5);
    expect(sleep.mock.calls.flat()).toEqual([10, 20, 40, 40]);
  });

  it.each(['28P01', '3D000', '42P01', '42703'])(
    'gives up at once on setup error %s',
    async (code) => {
      const check = vi.fn().mockRejectedValue(failure(code));
      await expect(waitForDb(check, { sleep })).rejects.toMatchObject({ code });
      expect(sleep).not.toHaveBeenCalled();
    },
  );
});

describe('database pool', () => {
  it('logs a dropped idle connection instead of crashing', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => pool.emit('error', new Error('gone'))).not.toThrow();
    expect(log).toHaveBeenCalledWith(expect.stringContaining('gone'));
    log.mockRestore();
  });
});
