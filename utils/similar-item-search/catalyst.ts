/**
 * PoE 1 飾品觸媒（ADR-0020 Decision 3、7）：戒指、項鍊、腰帶的觸媒品質只放大對應種類的詞綴（不含固定詞綴）。
 * - 推導草稿時，受影響詞綴的門檻以 0% 品質基準（顯示值 ÷ (1 + 品質)）計算，避免擋掉同階未上觸媒的物品。
 * - Craft Plan 對未上觸媒、未汙染的候選物品計入 20% 觸媒（含估算的觸媒成本）。
 * 詞綴種類依官方英文寫法判斷（`mods-tiers.json` 沒有詞綴標籤），是近似值。
 */
import type { PoeVersion } from '../trade-context';
import type { SourceLine } from './source-lines';

export type CatalystFamily =
  | 'attack'
  | 'attribute'
  | 'caster'
  | 'critical'
  | 'defence'
  | 'elemental'
  | 'life-mana'
  | 'physical-chaos'
  | 'resistance'
  | 'speed'
  | 'prefix'
  | 'suffix';

export interface CatalystQuality {
  family: CatalystFamily;
  /** 品質（%） */
  quality: number;
}

/** 觸媒能補到的品質上限 */
export const CATALYST_MAX_QUALITY = 20;
/** 稀有物品每個觸媒 +1% 品質：從 0 補到 20% 估 20 個 */
export const CATALYSTS_PER_FULL_QUALITY = 20;

/** 物品屬性 `Quality (… Modifiers)` 的種類名稱 → 觸媒種類 */
const FAMILY_BY_LABEL: Readonly<Record<string, CatalystFamily>> = {
  Attack: 'attack',
  Attribute: 'attribute',
  Caster: 'caster',
  Critical: 'critical',
  Defence: 'defence',
  'Elemental Damage': 'elemental',
  'Life and Mana': 'life-mana',
  'Physical and Chaos Damage': 'physical-chaos',
  Resistance: 'resistance',
  Speed: 'speed',
  Prefix: 'prefix',
  Suffix: 'suffix',
};

/** 觸媒種類 → 官方市集通貨代碼 */
export const CATALYST_CURRENCY: Readonly<Record<CatalystFamily, string>> = {
  attack: 'abrasive-catalyst',
  attribute: 'intrinsic-catalyst',
  caster: 'imbued-catalyst',
  critical: 'unstable-catalyst',
  defence: 'tempering-catalyst',
  elemental: 'turbulent-catalyst',
  'life-mana': 'fertile-catalyst',
  'physical-chaos': 'noxious-catalyst',
  resistance: 'prismatic-catalyst',
  speed: 'accelerating-catalyst',
  prefix: 'sinistral-catalyst',
  suffix: 'dextral-catalyst',
};

/** 依英文市集寫法判斷詞綴種類（前綴 / 後綴觸媒另以詞綴位置判斷） */
const FAMILY_TEXT: Readonly<Partial<Record<CatalystFamily, RegExp>>> = {
  attack: /\bAttacks?\b|Accuracy/i,
  attribute: /Strength|Dexterity|Intelligence|Attributes/i,
  caster: /Spell|Cast Speed/i,
  critical: /Critical Strike/i,
  defence: /Armour|Evasion|Energy Shield|\bWard\b/i,
  elemental: /(Fire|Cold|Lightning|Elemental) Damage/i,
  'life-mana': /\bLife\b|\bMana\b/i,
  'physical-chaos': /(Physical|Chaos) Damage/i,
  resistance: /Resistance/i,
  speed: /Attack Speed|Cast Speed|Movement Speed/i,
};

/** 觸媒會放大的詞綴分類（固定詞綴、附魔不受影響） */
const CATALYST_CATEGORIES = new Set(['explicit', 'crafted', 'fractured']);
const JEWELLERY = new Set(['accessory.ring', 'accessory.amulet', 'accessory.belt']);
const QUALITY_LABEL = /^Quality \((.+) Modifiers\)$/;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** 只有 PoE 1 的戒指、項鍊、腰帶有觸媒 */
export const isCatalystJewellery = (version: PoeVersion, category: string): boolean =>
  version === 'poe1' && JEWELLERY.has(category);

/** 物品上的觸媒品質（`properties` 裡的 `Quality (Resistance Modifiers): +20%`）；沒有時回傳 undefined */
export function catalystOfItem(item: Record<string, unknown>): CatalystQuality | undefined {
  const properties = Array.isArray(item.properties) ? item.properties : [];
  for (const property of properties) {
    if (!isRecord(property) || typeof property.name !== 'string') continue;
    const label = QUALITY_LABEL.exec(property.name)?.[1];
    const family = label ? FAMILY_BY_LABEL[label] : undefined;
    if (!family) continue;
    const raw =
      Array.isArray(property.values) && Array.isArray(property.values[0])
        ? property.values[0][0]
        : undefined;
    const quality = typeof raw === 'string' ? Number(raw.replace(/[^\d.]/g, '')) : NaN;
    if (Number.isFinite(quality) && quality > 0) return { family, quality };
  }
  return undefined;
}

/** 這一行詞綴是否被這種觸媒放大 */
export function catalystAffects(
  family: CatalystFamily,
  line: SourceLine,
  englishStatText: (statId: string) => string | undefined,
): boolean {
  if (!CATALYST_CATEGORIES.has(line.category) || line.valueless) return false;
  if (family === 'prefix' || family === 'suffix') return line.affix === family;
  const statId = `explicit.${line.statId.slice(line.statId.indexOf('.') + 1)}`;
  const text = englishStatText(statId) ?? line.text;
  return FAMILY_TEXT[family]?.test(text) ?? false;
}
