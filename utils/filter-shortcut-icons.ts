/**
 * Filter Shortcut 圖示解析與目錄（全本地分版＋複用 folder-icons 去重）：
 * - PoE 1：直接複用 `public/json/folder-icons/item-*.webp` 既有圖檔，加上 `filter-shortcut-icons/poe1-*.webp` 補齊欄位圖示。
 * - PoE 2：直接複用 `public/json/folder-icons/item-waystone.webp`，其餘全數使用自 PoE 2 封包抽取的 `filter-shortcut-icons/poe2-*.webp`。
 * - 不發送外部 CDN 請求，無重複圖片；使用者選「不顯示圖示」（`null`）或無對應圖示時退回簡稱文字。
 */
import { browser } from 'wxt/browser';
import shortcutIconsManifest from '../public/json/filter-shortcut-icons/index.json';
import { resolveFolderImageUrl } from './folder-icons';
import type { PoeVersion } from './trade-context';

export type ShortcutIconCategory = 'currency' | 'item';

export interface ShortcutIconLabels {
  en: string;
  'zh-TW': string;
  'zh-CN': string;
}

export interface ShortcutIconCatalogEntry {
  readonly id: string;
  readonly category: ShortcutIconCategory;
  readonly url: string;
  readonly games: readonly PoeVersion[];
  readonly fields: readonly string[];
  readonly labels: ShortcutIconLabels;
}

interface BundledShortcutIconManifestEntry {
  id: string;
  category: ShortcutIconCategory;
  file: string;
  games: PoeVersion[];
  fields: string[];
  labels: ShortcutIconLabels;
}

interface SharedFolderIconSpec {
  readonly id: string;
  readonly category: ShortcutIconCategory;
  readonly file: string;
  readonly games: readonly PoeVersion[];
  readonly fields: readonly string[];
  readonly labels: ShortcutIconLabels;
}

/**
 * 直接複用 `public/json/folder-icons/` 既有圖檔，避免在 `filter-shortcut-icons/` 重複存放相同圖片。
 */
const SHARED_FOLDER_ICONS: readonly SharedFolderIconSpec[] = Object.freeze([
  {
    id: 'folder:item-vaal',
    category: 'currency',
    file: 'item-vaal.webp',
    games: ['poe1'],
    fields: ['corrupted'],
    labels: { en: 'Vaal Orb', 'zh-TW': '瓦爾寶珠', 'zh-CN': '瓦尔宝珠' },
  },
  {
    id: 'folder:item-mirror',
    category: 'currency',
    file: 'item-mirror.webp',
    games: ['poe1'],
    fields: ['mirrored'],
    labels: { en: 'Mirror of Kalandra', 'zh-TW': '卡蘭德的魔鏡', 'zh-CN': '卡兰德的魔镜' },
  },
  {
    id: 'folder:item-alchemy',
    category: 'currency',
    file: 'item-alchemy.webp',
    games: ['poe1'],
    fields: [],
    labels: { en: 'Orb of Alchemy', 'zh-TW': '點金石', 'zh-CN': '点金石' },
  },
  {
    id: 'folder:item-divine',
    category: 'currency',
    file: 'item-divine.webp',
    games: ['poe1'],
    fields: [],
    labels: { en: 'Divine Orb', 'zh-TW': '神聖石', 'zh-CN': '神圣石' },
  },
  {
    id: 'folder:item-exalted',
    category: 'currency',
    file: 'item-exalted.webp',
    games: ['poe1'],
    fields: [],
    labels: { en: 'Exalted Orb', 'zh-TW': '崇高石', 'zh-CN': '崇高石' },
  },
  {
    id: 'folder:item-chaos',
    category: 'currency',
    file: 'item-chaos.webp',
    games: ['poe1'],
    fields: [],
    labels: { en: 'Chaos Orb', 'zh-TW': '混沌石', 'zh-CN': '混沌石' },
  },
  {
    id: 'folder:item-gcp',
    category: 'currency',
    file: 'item-gcp.webp',
    games: ['poe1'],
    fields: [],
    labels: { en: "Gemcutter's Prism", 'zh-TW': '寶石匠的稜鏡', 'zh-CN': '宝石匠的棱镜' },
  },
  {
    id: 'folder:item-essence',
    category: 'currency',
    file: 'item-essence.webp',
    games: ['poe1'],
    fields: [],
    labels: { en: 'Essence', 'zh-TW': '精髓', 'zh-CN': '精华' },
  },
  {
    id: 'folder:item-gem',
    category: 'item',
    file: 'item-gem.webp',
    games: ['poe1'],
    fields: ['gem_level'],
    labels: { en: 'Skill Gem', 'zh-TW': '技能寶石', 'zh-CN': '技能宝石' },
  },
  {
    id: 'folder:item-cluster-jewel',
    category: 'item',
    file: 'item-cluster-jewel.webp',
    games: ['poe1'],
    fields: [],
    labels: { en: 'Cluster Jewel', 'zh-TW': '星團珠寶', 'zh-CN': '星团珠宝' },
  },
  {
    id: 'folder:item-armour',
    category: 'item',
    file: 'item-armour.webp',
    games: ['poe1'],
    fields: [],
    labels: { en: 'Body Armour', 'zh-TW': '護甲', 'zh-CN': '护甲' },
  },
  {
    id: 'folder:item-shield',
    category: 'item',
    file: 'item-shield.webp',
    games: ['poe1'],
    fields: ['block'],
    labels: { en: 'Block', 'zh-TW': '格擋', 'zh-CN': '格挡' },
  },
  {
    id: 'folder:item-weapon',
    category: 'item',
    file: 'item-weapon.webp',
    games: ['poe1'],
    fields: [],
    labels: { en: 'Weapon', 'zh-TW': '武器', 'zh-CN': '武器' },
  },
  {
    id: 'folder:item-ring',
    category: 'item',
    file: 'item-ring.webp',
    games: ['poe1'],
    fields: [],
    labels: { en: 'Ring', 'zh-TW': '戒指', 'zh-CN': '戒指' },
  },
  {
    id: 'folder:item-map',
    category: 'item',
    file: 'item-map.webp',
    games: ['poe1'],
    fields: ['map_tier'],
    labels: { en: 'Map Tier', 'zh-TW': '地圖階級', 'zh-CN': '地图阶级' },
  },
  {
    id: 'folder:item-waystone',
    category: 'item',
    file: 'item-waystone.webp',
    games: ['poe2'],
    fields: ['map_tier'],
    labels: { en: 'Waystone Tier', 'zh-TW': '換界石階級', 'zh-CN': '换界石阶级' },
  },
]);

export function resolveBundledShortcutIconUrl(file: string): string {
  const path = `/json/filter-shortcut-icons/${file}`;
  try {
    if (typeof browser?.runtime?.getURL === 'function') {
      return browser.runtime.getURL(path as never);
    }
  } catch {
    // 測試或非擴充環境退回相對路徑
  }
  return path;
}

const BUNDLED_MANIFEST_ENTRIES =
  shortcutIconsManifest.icons as readonly BundledShortcutIconManifestEntry[];

function toSharedEntry(spec: SharedFolderIconSpec): ShortcutIconCatalogEntry {
  return {
    id: spec.id,
    category: spec.category,
    url: resolveFolderImageUrl(spec.file),
    games: spec.games,
    fields: spec.fields,
    labels: spec.labels,
  };
}

function toBundledEntry(entry: BundledShortcutIconManifestEntry): ShortcutIconCatalogEntry {
  return {
    id: entry.id,
    category: entry.category,
    url: resolveBundledShortcutIconUrl(entry.file),
    games: entry.games,
    fields: entry.fields,
    labels: entry.labels,
  };
}

function getAllCatalogEntries(): ShortcutIconCatalogEntry[] {
  return [
    ...SHARED_FOLDER_ICONS.map(toSharedEntry),
    ...BUNDLED_MANIFEST_ENTRIES.map(toBundledEntry),
  ];
}

export function getShortcutIconCatalog(
  gameVersion: PoeVersion,
  category?: ShortcutIconCategory,
): ShortcutIconCatalogEntry[] {
  return getAllCatalogEntries().filter(
    (entry) =>
      entry.games.includes(gameVersion) && (category === undefined || entry.category === category),
  );
}

export function getShortcutIconLabel(labels: ShortcutIconLabels, locale: string): string {
  if (locale === 'zh-TW') return labels['zh-TW'];
  if (locale === 'zh-CN') return labels['zh-CN'];
  return labels.en;
}

/**
 * 依遊戲版本解析快捷項圖示（PoE 1 與 PoE 2 各自對應獨立美術）：
 * - `explicitIcon === null`：使用者刻意不顯示圖示（退回簡稱文字）
 * - `explicitIcon` 有指定有效 id：使用該圖示
 * - 未指定：依 `gameVersion` 與 `fieldId` 查找對應的本地圖示，無對應時回傳 null
 */
export function resolveShortcutIcon(
  fieldId: string,
  explicitIcon: string | null | undefined,
  gameVersion: PoeVersion,
): ShortcutIconCatalogEntry | null {
  if (explicitIcon === null) return null;

  const allEntries = getAllCatalogEntries();
  if (typeof explicitIcon === 'string' && explicitIcon.trim()) {
    const trimmed = explicitIcon.trim();
    const exact = allEntries.find((entry) => entry.id === trimmed);
    if (exact) return exact;
  }

  const versionEntries = allEntries.filter((entry) => entry.games.includes(gameVersion));
  return versionEntries.find((entry) => entry.fields.includes(fieldId)) ?? null;
}
