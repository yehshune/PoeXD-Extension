// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, h, nextTick, ref, type App } from 'vue';
import DataUpdateSettings from '@/components/sidebar/settings/DataUpdateSettings.vue';
import { extensionMessaging } from '@/utils/extension-protocol';

const report = (source: 'bundled' | 'update', needsExtensionUpdate = false) => ({
  enabled: true,
  batches: [
    {
      batch: 'poe1/game',
      source,
      builtAt: '2026-12-10T00:00:00.000Z',
      patch: '3.30.0.6',
      ...(needsExtensionUpdate ? { needsExtensionUpdate: true } : {}),
    },
  ],
});

const flush = async () => {
  for (let i = 0; i < 5; i++) await nextTick();
  await new Promise((resolve) => setTimeout(resolve, 0));
};

describe('DataUpdateSettings', () => {
  let container: HTMLElement;
  let app: App | undefined;
  const enabled = ref(true);

  function mount() {
    app = createApp({
      render: () =>
        h(DataUpdateSettings, {
          enabled: enabled.value,
          'onUpdate:enabled': (value: boolean) => {
            enabled.value = value;
          },
        }),
    });
    app.mount(container);
  }

  const find = (test: string) => container.querySelector(`[data-test="${test}"]`);

  beforeEach(() => {
    enabled.value = true;
    container = document.createElement('div');
    document.body.appendChild(container);
  });

  afterEach(() => {
    app?.unmount();
    container.remove();
    vi.restoreAllMocks();
  });

  it('shows where each batch reads its data from and whether an extension update is needed', async () => {
    vi.spyOn(extensionMessaging, 'sendMessage').mockResolvedValue(report('update', true) as never);

    mount();
    await flush();

    expect(find('data-update-batches')?.textContent).toContain('3.30.0.6');
    expect(find('data-update-needs-extension-update')).not.toBeNull();
    expect(find('data-update-reset-btn')).not.toBeNull();
  });

  it('runs a forced check from "check now" and shows the new status', async () => {
    const send = vi
      .spyOn(extensionMessaging, 'sendMessage')
      .mockResolvedValueOnce(report('bundled') as never)
      .mockResolvedValueOnce(report('update') as never);
    mount();
    await flush();
    expect(find('data-update-reset-btn')).toBeNull();

    (find('data-update-check-btn') as HTMLButtonElement).click();
    await flush();

    expect(send).toHaveBeenLastCalledWith('dataUpdate:checkNow');
    expect(find('data-update-reset-btn')).not.toBeNull();
  });

  it('asks the background to reset when turned off', async () => {
    const send = vi
      .spyOn(extensionMessaging, 'sendMessage')
      .mockResolvedValue(report('bundled') as never);
    mount();
    await flush();

    enabled.value = false;
    await flush();

    expect(send).toHaveBeenLastCalledWith('dataUpdate:reset');
    expect(find('data-update-check-btn')).toBeNull();
  });

  it('shows an error when the background does not answer', async () => {
    vi.spyOn(extensionMessaging, 'sendMessage').mockRejectedValue(new Error('no receiver'));

    mount();
    await flush();

    expect(find('data-update-error')).not.toBeNull();
  });
});
