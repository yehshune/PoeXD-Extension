// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import SettingsPane from '@/components/sidebar/SettingsPane.vue';
import { createFullBackup, type FullBackupDeps } from '@/utils/full-backup';
import { resetI18nStateForTests } from '@/utils/i18n';
import { getDefaultPreferences } from '@/utils/preferences-contract';
import { createInstall, pobCode, type Install } from './helpers/full-backup-fixtures';
import { flushPromises, mountVue } from './helpers/vue-test';

let install: Install;
let deps: FullBackupDeps;

vi.mock('@/utils/preferences', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/utils/preferences')>()),
  getPreferences: vi.fn(async (version: 'poe1' | 'poe2') => ({
    ok: true,
    value: install.preferences[version],
  })),
}));
vi.mock('@/utils/full-backup/chrome', () => ({
  createChromeFullBackup: () => createFullBackup(deps),
  loadAllPreferences: async () => install.preferences,
}));

const $ = <T extends HTMLElement>(selector: string) => document.body.querySelector<T>(selector);
const section = () => $('[data-settings-section="tools-backup"]')!;
const action = (name: string) => $<HTMLButtonElement>(`[data-backup-action="${name}"]`)!;
const dialog = () => $('[data-test="backup-import-dialog"]');
const click = async (element: HTMLElement | null) => {
  element!.click();
  await flushPromises();
};
const checkboxOf = (root: ParentNode, id: string) =>
  root.querySelector<HTMLElement>(`[data-backup-category="${id}"] [role="checkbox"]`)!;

async function mountPane() {
  mountVue(SettingsPane);
  await flushPromises(4);
}

async function openSection() {
  await mountPane();
  await click(section().querySelector('header'));
  await flushPromises(4);
}

async function chooseFile(text: string) {
  const input = $<HTMLInputElement>('[data-backup-file]')!;
  Object.defineProperty(input, 'files', {
    configurable: true,
    value: [{ text: async () => text }],
  });
  input.dispatchEvent(new Event('change'));
  await flushPromises(4);
}

async function sourceFile() {
  const source = await createInstall();
  await source.preferences.poe1.update({ theme: 'caffeine' });
  await source.deps.pobBuilds('poe1').add({ name: 'File', code: pobCode('file') });
  const { content } = await createFullBackup(source.deps).exportBackup(['settings', 'pobBuilds']);
  return content;
}

describe('設定頁：備份與還原', () => {
  const alert = vi.fn(async () => undefined);
  const confirm = vi.fn(async () => true);

  beforeEach(async () => {
    resetI18nStateForTests('zh-TW');
    install = await createInstall();
    deps = install.deps;
    alert.mockClear();
    confirm.mockReset().mockResolvedValue(true);
    Object.assign(window, { poexdAlert: alert, poexdConfirm: confirm });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    Reflect.deleteProperty(window, 'poexdAlert');
    Reflect.deleteProperty(window, 'poexdConfirm');
  });

  it('是「狀態與關於」的第一個區塊，和關於、價格換算資料一樣預設收合；工具列沒有 ⋮', async () => {
    await mountPane();
    const ids = [...document.body.querySelectorAll('[data-settings-section^="tools-"]')].map(
      (element) => element.getAttribute('data-settings-section'),
    );
    expect(ids).toEqual(['tools-backup', 'tools-feature-status', 'tools-about', 'tools-economy']);
    for (const id of ['tools-backup', 'tools-about', 'tools-economy']) {
      expect(
        $(`[data-settings-section="${id}"]`)!.getAttribute('data-settings-section-collapsed'),
      ).toBe('true');
    }
    expect($('[data-settings-backup-menu]')).toBeNull();
    expect($('[data-settings-nav-target="tools-backup"]')).toBeNull();

    await click($('[data-settings-section="tools-about"] header'));
    expect(
      $('[data-settings-section="tools-about"]')!.hasAttribute('data-settings-section-collapsed'),
    ).toBe(false);
  });

  it.each(['匯入', '還原', 'backup', '恢復預設'])('搜尋設定「%s」找得到', async (query) => {
    vi.useFakeTimers();
    mountVue(SettingsPane);
    await flushPromises(4);
    await click($('[data-settings-search-toggle]'));
    const input = $<HTMLInputElement>('[data-settings-search]')!;
    input.value = query;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await vi.advanceTimersByTimeAsync(500);
    await flushPromises();
    expect(section().style.display).not.toBe('none');
    expect(section().hasAttribute('data-settings-section-collapsed')).toBe(false);
  });

  it('預設全選並顯示筆數與隱私提醒，匯出只包含勾選的類別', async () => {
    await install.deps.pobBuilds('poe1').add({ name: 'A', code: pobCode('a') });
    let blob: Blob | undefined;
    let filename = '';
    vi.spyOn(URL, 'createObjectURL').mockImplementation((value) => {
      blob = value as Blob;
      return 'blob:x';
    });
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      filename = this.download;
    });

    await openSection();
    const boxes = [...section().querySelectorAll('[role="checkbox"]')];
    expect(boxes).toHaveLength(7);
    expect(boxes.every((box) => box.getAttribute('aria-checked') === 'true')).toBe(true);
    expect($('[data-backup-category="pobBuilds"] [data-backup-count]')!.textContent).toContain('1');
    expect($('[data-backup-privacy]')!.textContent).toContain('沒有加密');

    await click(checkboxOf(section(), 'saleRecords'));
    await click(action('export'));
    await vi.waitFor(() => expect(blob).toBeDefined());
    expect(filename).toMatch(/^poexd_backup_\d{4}-\d{2}-\d{2}\.json$/);
    const { sections } = JSON.parse(await blob!.text());
    expect(Object.keys(sections)).toHaveLength(6);
    expect(sections).not.toHaveProperty('saleRecords');
  });

  it('讀不到資料時不下載檔案，改顯示原因', async () => {
    const create = vi.spyOn(URL, 'createObjectURL');
    deps = {
      ...install.deps,
      statGroupTemplates: () => {
        throw new Error('storage broken');
      },
    };
    await openSection();
    await click(action('export'));
    await vi.waitFor(() => expect(alert).toHaveBeenCalled());
    expect(alert.mock.calls[0]).toEqual([expect.stringContaining('storage broken'), '備份與還原']);
    expect(create).not.toHaveBeenCalled();
  });

  it('選檔後先預覽，取消不會改變任何資料', async () => {
    await openSection();
    await chooseFile(await sourceFile());
    expect(dialog()!.querySelectorAll('[data-backup-category]')).toHaveLength(2);
    expect(dialog()!.textContent).toContain('取代目前的設定');
    expect(dialog()!.textContent).toContain('每個版本最多 20 筆');
    await click($('[data-test="backup-import-cancel"]'));
    expect(dialog()).toBeNull();
    expect(install.preferences.poe1.read().theme).toBe(getDefaultPreferences('poe1').theme);
    expect(await install.deps.pobBuilds('poe1').list()).toEqual([]);
  });

  it('只匯入勾選的類別，結果顯示在同一個視窗', async () => {
    await openSection();
    await chooseFile(await sourceFile());
    await click(checkboxOf(dialog()!, 'settings'));
    await click($('[data-test="backup-import-confirm"]'));
    await vi.waitFor(() => expect($('[data-test="backup-import-results"]')).not.toBeNull());
    const results = [...dialog()!.querySelectorAll('[data-backup-result]')];
    expect(results.map((row) => row.getAttribute('data-backup-result'))).toEqual(['pobBuilds']);
    expect(results[0].textContent).toContain('新增 1 筆');
    expect(install.preferences.poe1.read().theme).not.toBe('caffeine');
    await vi.waitFor(() =>
      expect($('[data-backup-category="pobBuilds"] [data-backup-count]')!.textContent).toContain(
        '1',
      ),
    );
    await click($('[data-test="backup-import-close"]'));
    expect(dialog()).toBeNull();
  });

  it('匯入途中擋住關閉與其他動作，部分失敗時列出原因', async () => {
    const gate = Promise.withResolvers<void>();
    deps = {
      ...install.deps,
      pobBuilds: (version) => ({
        ...install.deps.pobBuilds(version),
        merge: async () => {
          await gate.promise;
          throw new Error('storage full');
        },
      }),
    };
    await openSection();
    await chooseFile(await sourceFile());
    await click($('[data-test="backup-import-confirm"]'));
    expect($<HTMLButtonElement>('[data-test="backup-import-cancel"]')!.disabled).toBe(true);
    expect($<HTMLButtonElement>('[data-test="backup-import-confirm"]')!.disabled).toBe(true);
    expect(['export', 'import', 'reset'].every((name) => action(name).disabled)).toBe(true);
    await click(dialog()!.querySelector('[data-slot="dialog-close"]'));
    expect(dialog()).not.toBeNull();

    gate.resolve();
    await vi.waitFor(() => expect($('[data-test="backup-import-results"]')).not.toBeNull());
    expect($('[data-backup-result="pobBuilds"]')!.textContent).toContain('storage full');
    expect($('[data-backup-result="settings"]')!.textContent).toContain('已套用');
    expect(dialog()!.textContent).toContain('部分資料沒有匯入');
  });

  it('其他分頁匯出的檔案說明該到哪裡匯入', async () => {
    await openSection();
    await chooseFile('{"format":"poexd-market-analytics","records":[]}');
    expect(dialog()).toBeNull();
    expect(alert.mock.calls[0]).toEqual([expect.stringContaining('市集統計頁'), '備份與還原']);
  });

  it('恢復預設值要先確認，並涵蓋兩個遊戲版本', async () => {
    await install.preferences.poe1.update({ theme: 'caffeine', sidebarModuleBookmarks: false });
    await install.preferences.poe2.update({ enableItemNormalizer: false });
    await openSection();
    confirm.mockResolvedValueOnce(false);
    await click(action('reset'));
    expect(install.preferences.poe1.read().theme).toBe('caffeine');

    await click(action('reset'));
    await vi.waitFor(() =>
      expect(install.preferences.poe2.read()).toEqual(getDefaultPreferences('poe2')),
    );
    expect(install.preferences.poe1.read()).toEqual(getDefaultPreferences('poe1'));
  });
});
