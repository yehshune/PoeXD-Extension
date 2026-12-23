import type { I18nKey } from './i18n';
import type { SettingsSectionId } from './sidebar-modules';
import type { PoeVersion } from './trade-context';

/**
 * 改版提示上的新功能：一個名稱、一句說明，點「前往」切到系統設定分頁並捲到對應區塊；
 * 有 `rowId` 時捲到該設定列並只高亮那一列，否則高亮整個區塊。
 *
 * 只放使用者不知道就會錯過、或會改變操作習慣的功能，每版最多 `MAX_RELEASE_HIGHLIGHTS` 項；
 * 沒有項目的版本不會跳出提示，其餘內容寫在 GitHub 的改版說明。
 * 每個項目標記它所屬的 `release`（major.minor）系列，跳過中間版本的使用者也看得到。
 */
export interface ReleaseHighlight {
  readonly id: string;
  /** 顯示此項目的版本系列，格式為 `major.minor` */
  readonly release: string;
  readonly labelKey: I18nKey;
  readonly descriptionKey: I18nKey;
  /** 指定遊戲版本時只於該版本市集顯示（例如 PoE 2 專屬功能） */
  readonly version?: PoeVersion;
  readonly section: SettingsSectionId;
  /** 設定列的控制項 id（SettingsRow 的 `controlId`）；指定時跳到並高亮該列 */
  readonly rowId?: string;
}

/** 改版提示一次最多列出的項目數；超過時保留較新的版本 */
export const MAX_RELEASE_HIGHLIGHTS = 3;

export const RELEASE_HIGHLIGHTS: readonly ReleaseHighlight[] = Object.freeze([
  {
    id: 'rune-override',
    release: '1.18',
    version: 'poe2',
    section: 'resultDisplay',
    rowId: 'enable-item-normalizer',
    labelKey: 'onboarding.update.highlight.runeOverride',
    descriptionKey: 'onboarding.update.highlight.runeOverride.description',
  },
  {
    id: 'sidebar-pinning',
    release: '1.19',
    section: 'pageLayout',
    rowId: 'sidebar-pinned',
    labelKey: 'onboarding.update.highlight.sidebarPinning',
    descriptionKey: 'onboarding.update.highlight.sidebarPinning.description',
  },
  {
    id: 'affix-selector',
    release: '1.19',
    section: 'searchHotkeys',
    rowId: 'enable-affix-selector',
    labelKey: 'onboarding.update.highlight.affixSelector',
    descriptionKey: 'onboarding.update.highlight.affixSelector.description',
  },
  {
    id: 'conversion-currency',
    release: '1.19',
    section: 'resultDisplay',
    rowId: 'enable-price-comparison',
    labelKey: 'onboarding.update.highlight.conversionCurrency',
    descriptionKey: 'onboarding.update.highlight.conversionCurrency.description',
  },
]);

/** 取出 `major.minor`；接受 `1.12.0`、`v1.12.3` 等格式，無法解析時回傳 null */
export function toReleaseSeries(version: string | undefined): string | null {
  const match = /^v?(\d+)\.(\d+)(?:\.\d+)*$/.exec(version?.trim() ?? '');
  return match ? `${Number(match[1])}.${Number(match[2])}` : null;
}

function parseSeries(series: string): readonly [number, number] {
  const [major, minor] = series.split('.').map(Number);
  return [major, minor];
}

/** 比較兩個 `major.minor` 系列；a 較舊時為負數 */
function compareSeries(a: string, b: string): number {
  const [aMajor, aMinor] = parseSeries(a);
  const [bMajor, bMinor] = parseSeries(b);
  return aMajor !== bMajor ? aMajor - bMajor : aMinor - bMinor;
}

/**
 * 回傳升級後還沒看過的新功能，較新的版本在前：系列晚於 `sinceVersion`（升級前的版本）
 * 且不晚於目前版本。同系列的小版更新沒有新項目；`sinceVersion` 未知或無法解析時，
 * 列出目前版本以前的所有系列。目前版本無法解析時不回傳任何項目。
 */
export function getReleaseHighlights(
  version: string | undefined,
  highlights: readonly ReleaseHighlight[] = RELEASE_HIGHLIGHTS,
  sinceVersion?: string,
  gameVersion?: PoeVersion,
): readonly ReleaseHighlight[] {
  const series = toReleaseSeries(version);
  if (!series) return [];
  const since = toReleaseSeries(sinceVersion);
  return highlights
    .filter(
      (highlight) =>
        (!gameVersion || !highlight.version || highlight.version === gameVersion) &&
        compareSeries(highlight.release, series) <= 0 &&
        (since === null || compareSeries(highlight.release, since) > 0),
    )
    .toSorted((a, b) => compareSeries(b.release, a.release));
}

/** Sidebar 傳給 SettingsPane 的跳轉請求；seq 讓重複點同一區塊也能再次觸發 */
export interface SettingsFocusRequest {
  readonly section: SettingsSectionId;
  /** 指定時捲到並高亮該設定列（見 ReleaseHighlight.rowId） */
  readonly rowId?: string;
  readonly seq: number;
}
