import { afterEach, describe, expect, it, vi } from 'vitest';

const messaging = vi.hoisted(() => ({
  sendMessage: vi.fn(),
  onMessage: vi.fn(),
}));
vi.mock('@/utils/extension-protocol', () => ({ extensionMessaging: messaging }));

import { createChromeSalesHost } from '@/components/market-analytics/sales-workspace/chrome-host';

describe('Chrome sales host', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.resetAllMocks();
  });

  it('sends ledger commands to Background and rejects with its error code', async () => {
    const { host } = createChromeSalesHost();
    messaging.sendMessage.mockResolvedValueOnce({ ok: true, value: { bytes: 7 } });
    await expect(host.ledger.call('usage')).resolves.toEqual({ bytes: 7 });
    expect(messaging.sendMessage).toHaveBeenCalledWith('marketAnalytics:command', {
      type: 'usage',
      request: undefined,
    });

    messaging.sendMessage.mockResolvedValueOnce({ ok: false, error: 'command-failed' });
    await expect(host.ledger.call('clearLedger')).rejects.toThrow('command-failed');
  });

  it('listens to ledger changes until stopped', () => {
    const stop = vi.fn();
    messaging.onMessage.mockReturnValue(stop);
    const { host } = createChromeSalesHost();
    const listener = vi.fn();

    const unsubscribe = host.ledger.onChange(listener);
    const [type, notify] = messaging.onMessage.mock.calls[0]!;
    expect(type).toBe('marketAnalytics:change');
    notify({ data: { type: 'restored' } });
    expect(listener).toHaveBeenCalledOnce();

    unsubscribe();
    expect(stop).toHaveBeenCalledOnce();
  });

  it('shows each toast for a few seconds', () => {
    vi.useFakeTimers();
    const { host, toasts } = createChromeSalesHost();
    host.toast('first');
    vi.advanceTimersByTime(2000);
    host.toast('second', 'error');
    expect(toasts.value.map(({ message, tone }) => [message, tone])).toEqual([
      ['first', 'default'],
      ['second', 'error'],
    ]);

    vi.advanceTimersByTime(1500);
    expect(toasts.value.map(({ message }) => message)).toEqual(['second']);
    vi.advanceTimersByTime(2000);
    expect(toasts.value).toEqual([]);
  });
});
