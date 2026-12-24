import { afterEach, describe, expect, it, vi } from 'vitest';
import { LiveSearchFetchRateGate } from '@/entrypoints/content/logic/live-search-fetch-rate-gate';
import { describeSearchQuota } from '@/entrypoints/content/logic/trade-search-quota';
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

const createGate = () => new LiveSearchFetchRateGate({ timer: { now: () => 0 } });

function observed(headers = HEADERS) {
  const gate = createGate();
  gate.observe(200, headers);
  return gate.getStateSnapshot();
}

describe('trade search quota', () => {
  afterEach(() => vi.useRealTimers());

  it('counts the tightest lasting limit, not the one that recovers in seconds', () => {
    const view = describeSearchQuota(observed(), 1000)!;
    expect(view.remaining).toBe(3);
    expect(view.windows.map(({ span, used }) => [span, used])).toEqual([
      [5, 3],
      [10, 1],
      [60, 6],
      [300, 57],
    ]);
  });

  it('treats a limit as recovered once its whole period has passed', () => {
    expect(describeSearchQuota(observed(), 301_000)?.remaining).toBe(15);
  });

  it('counts down while the official site blocks searches', () => {
    const blocked = observed({ ...HEADERS, 'x-rate-limit-ip-state': '9:10:60,9:60:0,9:300:0' });
    expect(describeSearchQuota(blocked, 20_000)?.restrictedSeconds).toBe(40);
    expect(describeSearchQuota(blocked, 61_000)?.restrictedSeconds).toBe(0);
  });

  it('keeps the last known state when a response has no limits', () => {
    const gate = createGate();
    const listener = vi.fn();
    expect(describeSearchQuota(gate.getStateSnapshot(), 0)).toBeUndefined();
    gate.subscribe(listener);
    gate.observe(200, HEADERS);
    gate.observe(200, {});
    expect(listener).toHaveBeenCalledTimes(1);
    expect(describeSearchQuota(gate.getStateSnapshot(), 0)?.windows).toHaveLength(4);
  });

  it('holds back a request while a limit seen by the official page is active', () => {
    const gate = createGate();
    gate.observe(429, { ...HEADERS, 'x-rate-limit-ip-state': '9:10:60,9:60:0,9:300:0' });
    expect(gate.getWaitMs()).toBe(60_000);
  });

  it('drops its own estimate once a newer response shows free quota, but not an official limit', () => {
    let now = 0;
    const gate = new LiveSearchFetchRateGate({ timer: { now: () => now } });
    const free = { ...HEADERS, 'x-rate-limit-account-state': '1:5:0' };
    gate.observe(200, { ...free, 'x-rate-limit-ip-state': '1:10:0,6:60:0,60:300:0' });
    expect(gate.getWaitMs()).toBe(300_000);
    now = 120_000;
    gate.observe(200, free);
    expect(gate.getWaitMs()).toBe(0);
    gate.observe(429, { 'retry-after': '60' });
    gate.observe(200, free);
    expect(gate.getWaitMs()).toBe(60_000);
    expect(describeSearchQuota(gate.getStateSnapshot(), now)?.restrictedSeconds).toBe(60);
  });

  it('keeps a queued request waiting when the limit is extended meanwhile', async () => {
    vi.useFakeTimers();
    const fetchClient = vi.fn(async () => new Response());
    const gate = new LiveSearchFetchRateGate({ fetchClient });
    gate.observe(429, { 'retry-after': '5' });
    const patient = gate.fetch('/search');
    const impatient = gate.fetch('/search', undefined, { maxWaitMs: 8000 });
    await vi.advanceTimersByTimeAsync(2000);
    gate.observe(429, { 'retry-after': '20' });
    await vi.advanceTimersByTimeAsync(3000);
    expect(await impatient).toBeNull();
    expect(fetchClient).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(17_000);
    expect(await patient).toBeInstanceOf(Response);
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
