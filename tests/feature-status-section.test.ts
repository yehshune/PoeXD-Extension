// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, h, nextTick, shallowRef, type App } from 'vue';
import SettingsPane from '@/components/sidebar/SettingsPane.vue';
import SystemInfoSections from '@/components/sidebar/settings/SystemInfoSections.vue';
import FeatureStatusSection from '@/components/sidebar/settings/FeatureStatusSection.vue';
import { listenPoeEvent } from '@/utils/event-contracts';
import { extensionMessaging } from '@/utils/extension-protocol';
import { resetI18nStateForTests } from '@/utils/i18n';
import { pageFeatureHealth } from '@/utils/page-feature-health';
import { DEFAULT_PREFERENCES } from '@/utils/preferences';
import { ISSUES_PAGE_URL } from '@/utils/support-links';

const preferences = vi.hoisted(() => ({ current: {} as Record<string, unknown> }));
vi.mock('@/utils/preferences', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getPreferences: async () => ({
    ok: true,
    value: { read: () => preferences.current, subscribe: () => () => {} },
  }),
}));

let app: App | undefined;
let container: HTMLElement;
const onOpenSetting = vi.fn();
const $ = (selector: string) => container.querySelector<HTMLElement>(selector);

async function mountSection() {
  container = document.createElement('div');
  document.body.append(container);
  app = createApp({
    render: () => h(FeatureStatusSection, { rates: 'valid', onOpenSetting }),
  });
  app.mount(container);
  await nextTick();
  await nextTick();
}

beforeEach(() => {
  resetI18nStateForTests('zh-TW');
  window.history.replaceState(null, '', '/trade2/search/poe2/Standard');
  preferences.current = { ...DEFAULT_PREFERENCES };
});
afterEach(() => {
  app?.unmount();
  pageFeatureHealth.setMissing([]);
  document.body.innerHTML = '';
  onOpenSetting.mockClear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('FeatureStatusSection', () => {
  it('沒有暫停時預設收合，只顯示摘要；展開後才列出各項', async () => {
    document.body.innerHTML = '<div class="search-advanced-items"></div>';
    await mountSection();
    expect($('[data-test="feature-status-summary"]')?.textContent).toMatch(/\d+ 項正常/);
    expect($('[data-feature]')).toBeNull();
    $('[data-test="feature-status-toggle"]')!.click();
    await nextTick();
    expect($('[data-feature="search-form"]')?.dataset.status).toBe('working');
    expect($('[data-feature="result-pin"]')?.textContent).toContain('搜尋後才會出現');
  });

  it('有暫停時自動展開並排在最前，可執行備用入口與複製診斷資訊', async () => {
    const writeText = vi.fn(async (_text: string) => {});
    vi.stubGlobal('chrome', { runtime: { getManifest: () => ({ version: '9.9.9' }) } });
    vi.stubGlobal('navigator', { userAgent: 'UA', clipboard: { writeText } });
    await mountSection();
    pageFeatureHealth.setMissing([
      { feature: 'filter-affix-button', detail: '.filter-group' },
      { feature: 'result-price', detail: '.price' },
    ]);
    await nextTick();
    expect($('[data-status-group]')?.dataset.statusGroup).toBe('paused');
    expect($('[data-test="feature-status-summary"]')?.textContent).toMatch(/^2 項暫停/);

    const opened = vi.fn();
    const stop = listenPoeEvent('poexd-open-affix-modal', opened);
    const actions = container.querySelectorAll<HTMLElement>('[data-fallback-action]');
    expect(actions).toHaveLength(1);
    actions[0]!.click();
    expect(opened).toHaveBeenCalledTimes(1);
    stop();

    $('[data-test="page-feature-health-copy"]')!.click();
    expect(writeText.mock.calls[0]![0]).toContain('- result-price: paused [missing] .price');
    expect(writeText.mock.calls[0]![0]).toContain('PoeXD 9.9.9');
  });

  it('回報問題是在新分頁開啟 GitHub Issues 的連結', async () => {
    await mountSection();
    $('[data-test="feature-status-toggle"]')!.click();
    await nextTick();
    const report = $('a[data-test="page-feature-health-report"]') as HTMLAnchorElement | null;
    expect(report?.textContent).toContain('回報問題');
    expect(report?.href).toBe(ISSUES_PAGE_URL);
    expect(report?.target).toBe('_blank');
    expect(report?.rel).toBe('noopener noreferrer');
  });

  it('擴充更新後舊頁面讀不到版本時，仍提示複製失敗', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const invalidated = () => {
      throw new Error('Extension context invalidated.');
    };
    vi.stubGlobal('chrome', { runtime: { getManifest: invalidated } });
    await mountSection();
    $('[data-test="feature-status-toggle"]')!.click();
    await nextTick();
    const toasts: unknown[] = [];
    const stop = listenPoeEvent('poexd-toast', (detail) => toasts.push(detail));
    $('[data-test="page-feature-health-copy"]')!.click();
    await nextTick();
    expect(toasts).toMatchObject([{ tone: 'error' }]);
    stop();
  });

  it('已關閉的功能可前往對應的設定', async () => {
    preferences.current = { ...DEFAULT_PREFERENCES, enableResultPobCopy: false };
    await mountSection();
    $('[data-test="feature-status-toggle"]')!.click();
    await nextTick();
    expect($('[data-feature="result-pob-copy"]')?.dataset.status).toBe('off');
    $('[data-open-setting="enable-result-pob-copy"]')!.click();
    expect(onOpenSetting).toHaveBeenCalledWith(
      expect.objectContaining({ section: 'resultDisplay', rowId: 'enable-result-pob-copy' }),
    );
  });

  it('設定頁正在搜尋時要求看功能狀態，會先結束搜尋再展開', async () => {
    vi.spyOn(extensionMessaging, 'sendMessage').mockResolvedValue(undefined as never);
    const request = shallowRef(0);
    container = document.createElement('div');
    document.body.append(container);
    app = createApp({
      render: () => h(SettingsPane, { featureStatusRequest: request.value }),
    });
    app.mount(container);
    await nextTick();
    $('[data-settings-search-toggle]')!.click();
    await nextTick();
    const input = $('[data-settings-search]') as HTMLInputElement;
    input.value = '主題';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    const section = $('[data-settings-section="tools-feature-status"]')!;
    await vi.waitFor(() => expect(section.style.display).toBe('none'));

    request.value += 1;
    await nextTick();
    await nextTick();
    expect($('[data-settings-search]')).toBeNull();
    expect(section.style.display).not.toBe('none');
    expect($('[data-test="feature-status-toggle"]')?.getAttribute('aria-expanded')).toBe('true');
  });

  it('手動更新匯率時連線中斷，匯率列為暫停', async () => {
    const happyDom = (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM;
    happyDom.setURL('https://www.pathofexile.com/trade/search/Settlers');
    vi.spyOn(extensionMessaging, 'sendMessage').mockImplementation((async (type: string) => {
      if (type === 'economy:fetchCurrencyRates') throw new Error('連線中斷');
      return undefined;
    }) as never);
    container = document.createElement('div');
    document.body.append(container);
    app = createApp(SystemInfoSections);
    app.mount(container);
    await nextTick();
    await nextTick();
    $('[data-settings-section="tools-economy"] button')!.click();
    await vi.waitFor(() =>
      expect($('[data-feature="economy-rates"]')?.dataset.status).toBe('paused'),
    );
    pageFeatureHealth.setDataFailure('economy-rates', null);
  });
});
