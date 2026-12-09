import {
  getGameIconById,
  getGameIconLabel,
  getGameIconsByCategory,
  resolveGameIconFile,
  resolveGameIconUrl,
  type GameIconCategory,
  type GameIconLabels,
} from './game-icons';
import { getPoeVersion, type PoeVersion } from './trade-context';

export type FolderIconCategory = 'class' | 'item' | 'atlas';
export type FolderIconPickerTab = 'class' | 'item' | 'atlas' | 'general';

export type FolderIconLabels = GameIconLabels;

export interface FolderImageIconEntry {
  id: string;
  category: FolderIconCategory;
  file: string;
  wide: boolean;
  games: PoeVersion[];
  labels: FolderIconLabels;
  ascendancyName?: string;
}

export const FOLDER_LUCIDE_ICONS = [
  { id: 'lucide:star', iconKey: 'star', labels: { en: 'Star', 'zh-TW': '星號', 'zh-CN': '星号' } },
  {
    id: 'lucide:zap',
    iconKey: 'zap',
    labels: { en: 'Live / Fast', 'zh-TW': '即時／搶購', 'zh-CN': '实时／抢购' },
  },
  {
    id: 'lucide:flame',
    iconKey: 'flame',
    labels: { en: 'Hot / Build', 'zh-TW': '熱門／流派', 'zh-CN': '热门／流派' },
  },
  {
    id: 'lucide:crown',
    iconKey: 'crown',
    labels: { en: 'Endgame', 'zh-TW': '終局／畢業', 'zh-CN': '终局／毕业' },
  },
  {
    id: 'lucide:gem',
    iconKey: 'gem',
    labels: { en: 'Valuable', 'zh-TW': '高價／寶石', 'zh-CN': '高价／宝石' },
  },
  {
    id: 'lucide:sword',
    iconKey: 'sword',
    labels: { en: 'Offense', 'zh-TW': '攻擊／武器', 'zh-CN': '攻击／武器' },
  },
  {
    id: 'lucide:shield',
    iconKey: 'shield',
    labels: { en: 'Defense', 'zh-TW': '防禦／生存', 'zh-CN': '防御／生存' },
  },
  {
    id: 'lucide:sparkles',
    iconKey: 'sparkles',
    labels: { en: 'Crafting', 'zh-TW': '工藝／製作', 'zh-CN': '工艺／制作' },
  },
  {
    id: 'lucide:scroll',
    iconKey: 'scroll',
    labels: { en: 'Shopping List', 'zh-TW': '清單／計畫', 'zh-CN': '清单／计划' },
  },
  {
    id: 'lucide:target',
    iconKey: 'target',
    labels: { en: 'Target', 'zh-TW': '目標追蹤', 'zh-CN': '目标追踪' },
  },
  {
    id: 'lucide:tag',
    iconKey: 'tag',
    labels: { en: 'Tag', 'zh-TW': '標籤分類', 'zh-CN': '标签分类' },
  },
  {
    id: 'lucide:heart',
    iconKey: 'heart',
    labels: { en: 'Favorite', 'zh-TW': '最愛', 'zh-CN': '收藏' },
  },
] as const;

export type FolderLucideIconId = (typeof FOLDER_LUCIDE_ICONS)[number]['id'];
export type FolderLucideIconKey = (typeof FOLDER_LUCIDE_ICONS)[number]['iconKey'];

export const FOLDER_COLORS = [
  {
    id: 'amber',
    swatch: 'var(--pxd-folder-amber)',
    textClass: 'text-(--pxd-folder-amber)',
    labels: { en: 'Amber', 'zh-TW': '琥珀金', 'zh-CN': '琥珀金' },
  },
  {
    id: 'red',
    swatch: 'var(--pxd-folder-red)',
    textClass: 'text-(--pxd-folder-red)',
    labels: { en: 'Crimson', 'zh-TW': '緋紅', 'zh-CN': '绯红' },
  },
  {
    id: 'rose',
    swatch: 'var(--pxd-folder-rose)',
    textClass: 'text-(--pxd-folder-rose)',
    labels: { en: 'Rose', 'zh-TW': '玫瑰紅', 'zh-CN': '玫瑰红' },
  },
  {
    id: 'purple',
    swatch: 'var(--pxd-folder-purple)',
    textClass: 'text-(--pxd-folder-purple)',
    labels: { en: 'Purple', 'zh-TW': '紫羅蘭', 'zh-CN': '紫罗兰' },
  },
  {
    id: 'blue',
    swatch: 'var(--pxd-folder-blue)',
    textClass: 'text-(--pxd-folder-blue)',
    labels: { en: 'Blue', 'zh-TW': '寶藍', 'zh-CN': '宝蓝' },
  },
  {
    id: 'cyan',
    swatch: 'var(--pxd-folder-cyan)',
    textClass: 'text-(--pxd-folder-cyan)',
    labels: { en: 'Cyan', 'zh-TW': '青藍', 'zh-CN': '青蓝' },
  },
  {
    id: 'emerald',
    swatch: 'var(--pxd-folder-emerald)',
    textClass: 'text-(--pxd-folder-emerald)',
    labels: { en: 'Emerald', 'zh-TW': '翡翠綠', 'zh-CN': '翡翠绿' },
  },
  {
    id: 'lime',
    swatch: 'var(--pxd-folder-lime)',
    textClass: 'text-(--pxd-folder-lime)',
    labels: { en: 'Lime', 'zh-TW': '嫩綠', 'zh-CN': '嫩绿' },
  },
] as const;

export type FolderColorId = (typeof FOLDER_COLORS)[number]['id'];

const LUCIDE_ICON_BY_ID = new Map<string, (typeof FOLDER_LUCIDE_ICONS)[number]>(
  FOLDER_LUCIDE_ICONS.map((entry) => [entry.id, entry]),
);
const COLOR_BY_ID = new Map<string, (typeof FOLDER_COLORS)[number]>(
  FOLDER_COLORS.map((entry) => [entry.id, entry]),
);

const MAX_ICON_ID_LENGTH = 80;

const FOLDER_CATEGORY_MAP: Record<FolderIconCategory, readonly GameIconCategory[]> = {
  class: ['class'],
  item: ['currency', 'item'],
  atlas: ['atlas'],
};

function currentGameVersion(): PoeVersion {
  return typeof window !== 'undefined' ? getPoeVersion() : 'poe1';
}

export function normalizeFolderIcon(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > MAX_ICON_ID_LENGTH) return undefined;
  // 忽略舊版或 TFT 匯入預設值
  if (trimmed === 'TFT') return undefined;
  if (getGameIconById(trimmed) || LUCIDE_ICON_BY_ID.has(trimmed)) {
    return trimmed;
  }
  return undefined;
}

export function normalizeFolderColor(value: unknown): FolderColorId | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return COLOR_BY_ID.has(trimmed) ? (trimmed as FolderColorId) : undefined;
}

/**
 * 將正規化後的 `icon` 與 `color` 套用到目標資料夾物件（無效或未設定時刪除對應屬性）。
 */
export function applyFolderAppearance<T extends { icon?: string; color?: string }>(
  target: T,
  appearance: { icon?: unknown; color?: unknown },
): T {
  const nextIcon = normalizeFolderIcon(appearance.icon);
  const nextColor = normalizeFolderColor(appearance.color);
  if (nextIcon) target.icon = nextIcon;
  else delete target.icon;
  if (nextColor) target.color = nextColor;
  else delete target.color;
  return target;
}

export function getFolderImageIcons(
  category: FolderIconCategory,
  gameVersion: PoeVersion,
): FolderImageIconEntry[] {
  return getGameIconsByCategory(FOLDER_CATEGORY_MAP[category], gameVersion).map((entry) => ({
    id: entry.id,
    category,
    file: entry.files[gameVersion]!,
    wide: entry.wide,
    games: Object.keys(entry.files) as PoeVersion[],
    labels: entry.labels,
    ...(entry.ascendancyName ? { ascendancyName: entry.ascendancyName } : {}),
  }));
}

export function resolveFolderImageUrl(file: string): string {
  return resolveGameIconUrl(file);
}

export type ResolvedFolderIcon =
  | { kind: 'image'; id: string; url: string; wide: boolean; labels: FolderIconLabels }
  | {
      kind: 'lucide';
      id: FolderLucideIconId;
      iconKey: FolderLucideIconKey;
      labels: FolderIconLabels;
    };

export function resolveFolderIcon(
  iconId: string | undefined,
  gameVersion: PoeVersion = currentGameVersion(),
): ResolvedFolderIcon | undefined {
  const normalized = normalizeFolderIcon(iconId);
  if (!normalized) return undefined;
  const image = getGameIconById(normalized);
  if (image) {
    const file = resolveGameIconFile(image, gameVersion);
    if (file) {
      return {
        kind: 'image',
        id: image.id,
        url: resolveGameIconUrl(file),
        wide: image.wide,
        labels: image.labels,
      };
    }
  }
  const lucide = LUCIDE_ICON_BY_ID.get(normalized);
  if (lucide) {
    return {
      kind: 'lucide',
      id: lucide.id,
      iconKey: lucide.iconKey,
      labels: lucide.labels,
    };
  }
  return undefined;
}

export function getFolderColorSpec(colorId: string | undefined) {
  const normalized = normalizeFolderColor(colorId);
  return normalized ? COLOR_BY_ID.get(normalized) : undefined;
}

export function getFolderIconLabel(labels: FolderIconLabels, locale: string): string {
  return getGameIconLabel(labels, locale);
}

/**
 * 依遊戲版本與 PoB 解析出的昇華／職業名稱，尋找對應的資料夾圖示 ID。
 * 優先比對昇華（如 `Slayer`、`Invoker`），找不到時退回基礎職業（如 `Duelist`、`Monk`）。
 */
export function findAscendancyFolderIcon(
  gameVersion: PoeVersion,
  ascendancyName: string | undefined,
  className?: string,
): string | undefined {
  const candidates = getFolderImageIcons('class', gameVersion);
  const normalizeName = (name: string | undefined) =>
    (name ?? '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '');

  const ascNorm = normalizeName(ascendancyName);
  const ascAlias = ascNorm === 'raider' ? 'warden' : ascNorm;
  if (ascAlias && ascAlias !== 'none') {
    const matched = candidates.find(
      (entry) => entry.id.includes(':asc:') && normalizeName(entry.ascendancyName) === ascAlias,
    );
    if (matched) return matched.id;
  }

  const classNorm = normalizeName(className);
  if (classNorm && classNorm !== 'none') {
    const matched = candidates.find(
      (entry) => entry.id.includes(':class:') && normalizeName(entry.ascendancyName) === classNorm,
    );
    if (matched) return matched.id;
  }

  return undefined;
}

/**
 * 將 PoB 的英文昇華或職業名稱翻譯為指定語系名稱（如 `Chieftain` → `酋長`）。
 * 若找不到對應項目則回傳原始名稱。
 */
export function localizeAscendancyOrClassName(
  gameVersion: PoeVersion,
  ascendancyName: string | undefined,
  className: string | undefined,
  locale: string,
): string {
  const iconId = findAscendancyFolderIcon(gameVersion, ascendancyName, className);
  if (iconId) {
    const entry = getGameIconById(iconId);
    if (entry) return getFolderIconLabel(entry.labels, locale);
  }
  // PoE 1 舊版 PoB 可能仍寫 Raider，對應至新版昇華列或舊譯名
  return (ascendancyName || className || '').trim();
}

/**
 * 判斷已儲存的 PoB 流派名稱是否為任一語系自動產生的預設名稱（未經使用者手動改名），
 * 包含 `{昇華} Lv.{等級}` 與 `{昇華} · {主技能}` 兩種格式。
 */
export function isDefaultAscendancyBuildName(
  gameVersion: PoeVersion,
  storedName: string | undefined,
  ascendancyName: string | undefined,
  className: string | undefined,
  level: number,
  mainSkillCandidates?: readonly string[],
): boolean {
  if (!storedName) return true;
  const classLabels = new Set<string>([
    (ascendancyName || className || 'Build').trim(),
    ...(['en', 'zh-TW', 'zh-CN'] as const).map(
      (loc) =>
        localizeAscendancyOrClassName(gameVersion, ascendancyName, className, loc) || 'Build',
    ),
  ]);
  for (const label of classLabels) {
    if (storedName === `${label} Lv.${level}`) return true;
    if (mainSkillCandidates) {
      for (const skill of mainSkillCandidates) {
        if (skill && storedName === `${label} · ${skill}`) return true;
      }
    }
  }
  return false;
}
