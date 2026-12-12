import { describe, expect, it, vi } from 'vitest';
import { reusableDatabase } from '@/utils/market-analytics/indexeddb-ledger-store';

function fakeDatabase() {
  return new EventTarget() as unknown as IDBDatabase;
}

describe('reusableDatabase', () => {
  it('reuses one connection across calls', async () => {
    const open = vi.fn(async () => fakeDatabase());
    const db = reusableDatabase(open);

    const first = await db();
    expect(await db()).toBe(first);
    expect(open).toHaveBeenCalledTimes(1);
  });

  it.each(['versionchange', 'close'])('opens a new connection after %s', async (event) => {
    const open = vi.fn(async () => fakeDatabase());
    const db = reusableDatabase(open);

    const first = await db();
    first.dispatchEvent(new Event(event));

    const second = await db();
    expect(second).not.toBe(first);
    expect(open).toHaveBeenCalledTimes(2);
  });

  it('tries again after a failed open', async () => {
    const open = vi
      .fn<() => Promise<IDBDatabase>>()
      .mockRejectedValueOnce(new Error('blocked'))
      .mockResolvedValue(fakeDatabase());
    const db = reusableDatabase(open);

    await expect(db()).rejects.toThrow('blocked');
    await expect(db()).resolves.toBeDefined();
  });
});
