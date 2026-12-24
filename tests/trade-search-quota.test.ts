import { describe, expect, it, vi } from 'vitest';
import {
  describeSearchQuota,
  TradeSearchQuota,
} from '@/entrypoints/content/logic/trade-search-quota';
import {
  observeRateLimit,
  parseRateLimitObservation,
  serializeRateLimitObservation,
} from '@/utils/result-board/board-events';

const HEADERS: Record<string, string> = {
  'x-rate-limit-rules': 'Account,Ip',
  'x-rate-limit-account': '3:5:60',
  'x-rate-limit-account-state': '3:5:0',
  'x-rate-limit-ip': '8:10:60,15:60:120,60:300:1800',
  'x-rate-limit-ip-state': '1:10:0,6:60:0,57:300:0',
};
const read = (headers: Record<string, string>) => (name: string) =>
  headers[name.toLowerCase()] ?? null;

function observed(headers = HEADERS) {
  const quota = new TradeSearchQuota(() => 0);
  quota.record(headers);
  return quota.read()!;
}

describe('trade search quota', () => {
  it('counts the tightest lasting limit, not the one that recovers in seconds', () => {
    const view = describeSearchQuota(observed(), 1000);
    expect(view.remaining).toBe(3);
    expect(view.windows.map(({ span, used }) => [span, used])).toEqual([
      [5, 3],
      [10, 1],
      [60, 6],
      [300, 57],
    ]);
  });

  it('treats a limit as recovered once its whole period has passed', () => {
    expect(describeSearchQuota(observed(), 301_000).remaining).toBe(15);
  });

  it('counts down while the official site blocks searches', () => {
    const blocked = observed({ ...HEADERS, 'x-rate-limit-ip-state': '9:10:60,9:60:0,9:300:0' });
    expect(describeSearchQuota(blocked, 20_000).restrictedSeconds).toBe(40);
    expect(describeSearchQuota(blocked, 61_000).restrictedSeconds).toBe(0);
  });

  it('keeps the last known state when a response has no limits', () => {
    const quota = new TradeSearchQuota(() => 0);
    const listener = vi.fn();
    quota.subscribe(listener);
    quota.record(HEADERS);
    quota.record({});
    expect(listener).toHaveBeenCalledTimes(1);
    expect(quota.read()?.windows).toHaveLength(4);
  });

  it('passes only the limit headers between worlds and rejects malformed ones', () => {
    const observation = observeRateLimit(429, read({ ...HEADERS, cookie: 'secret' }))!;
    expect(observation.headers).toEqual(HEADERS);
    expect(parseRateLimitObservation(serializeRateLimitObservation(observation))).toEqual(
      observation,
    );
    expect(observeRateLimit(200, read({}))).toBeUndefined();
    expect(parseRateLimitObservation('{"status":200}')).toBeUndefined();
    expect(parseRateLimitObservation({})).toBeUndefined();
  });
});
