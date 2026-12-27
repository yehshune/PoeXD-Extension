import { shallowRef, nextTick } from 'vue';

export interface TierDropdownItemSpec {
  id: string;
  type: 'switch_category' | 'trigger_modal' | 'header' | 'tier' | 'mod_group_option';
  label: string;
  categoryLabel?: string;
  tierName?: string;
  tierLevel?: number;
  rangeText?: string;
  valMin?: string;
  valMax?: string;
  isRange?: boolean;
  groupId?: string;
  groupIndex?: number;
  affinityLabel?: string;
  isActive?: boolean;
}

/**
 * 解析 Tier 項目的「階級與等級 (不可點擊標籤)」與「詞綴數值範圍 (點擊填入)」
 */
export function getTierParts(item: TierDropdownItemSpec): { tag: string; range: string } {
  // 1. 若有顯式提供 tierName
  if (item.tierName) {
    const tag = `${item.tierName}${item.tierLevel != null ? ` (Lv.${item.tierLevel})` : ''}`;
    let range = item.rangeText?.trim() || '';
    if (!range) {
      if (item.valMin && item.valMax) {
        range = `(${item.valMin} ~ ${item.valMax})`;
      } else if (item.valMin) {
        range = `(${item.valMin} ~ ${item.valMin})`;
      }
    }
    return { tag, range: range || item.label };
  }

  // 2. 從 item.label 解析 "T1 (Lv.85) (10 ~ 20)" 或 "T1 (10 ~ 20)"
  const match = item.label.match(/^(T\d+(?:\s*\(Lv\.\d+\))?)(.*)$/);
  if (match) {
    const tag = match[1].trim();
    let rest = match[2].trim();
    if (!rest) {
      if (item.rangeText?.trim()) {
        rest = item.rangeText.trim();
      } else if (item.valMin && item.valMax) {
        rest = `(${item.valMin} ~ ${item.valMax})`;
      } else if (item.valMin) {
        rest = `(${item.valMin} ~ ${item.valMin})`;
      }
    }
    if (!rest) {
      return { tag: '', range: item.label };
    }
    return { tag, range: rest };
  }

  // 3. 非 T 階格式 (例如測試用 "Button 1 Tier")
  return { tag: '', range: item.label };
}

/**
 * 將 "T1 (Lv.86)" 拆分為階級代碼 ("T1") 與等級標籤 ("(Lv.86)")，便於固定欄寬垂直對齊
 */
export function parseTierTagParts(tag: string): { tier: string; level: string } {
  const match = tag.match(/^(T\d+)\s*(\(Lv\.\d+\))$/);
  if (match) {
    return { tier: match[1], level: match[2] };
  }
  return { tier: tag, level: '' };
}

/**
 * 取得 Tier 項目的最小與最大數值，單一數值時兩者相同
 */
export function getTierValues(item: TierDropdownItemSpec): { min: string; max: string } {
  const min = item.valMin ?? '';
  const max = item.valMax ?? item.valMin ?? '';
  return { min, max };
}

export type TierBound = 'min' | 'max';

/** 至少要有這麼多階，才由數值走向判斷哪邊較好；兩階常是不同來源的詞綴湊在一起 */
const MIN_TIERS_FOR_DIRECTION = 3;

/**
 * 由整張階級表（T1 在前）的走向判斷「至少此階」要填的欄位：越高階數值越大填最小，越小填最大。
 * 附帶減益（藥劑的 -39% 回復量、96% 消耗倍率）只看正負號會判斷錯。
 * 需求等級或數值沒有逐階變化時視為不同來源混在一起，回傳 undefined。
 */
export function getTierLadderBound(items: readonly TierDropdownItemSpec[]): TierBound | undefined {
  const tiers = items
    .filter((item) => item.type === 'tier')
    .map((item) => {
      const { min, max } = getTierValues(item);
      return {
        level: Number(item.tierLevel ?? NaN),
        min: min === '' ? NaN : Number(min),
        max: max === '' ? NaN : Number(max),
      };
    });
  if (tiers.length < MIN_TIERS_FOR_DIRECTION) return undefined;

  const everyStep = (isStep: (higher: (typeof tiers)[0], lower: (typeof tiers)[0]) => boolean) =>
    tiers.slice(1).every((lower, i) => isStep(tiers[i], lower));
  if (!everyStep((higher, lower) => higher.level > lower.level)) return undefined;
  if (everyStep((higher, lower) => higher.min > lower.min && higher.max > lower.max)) return 'min';
  if (everyStep((higher, lower) => higher.min < lower.min && higher.max < lower.max)) return 'max';
  return undefined;
}

/**
 * 「至少此階」要填的欄位。優先用階級表的走向；看不出走向時依正負號：
 * 市集數值為負（減少需求、-# 承受傷害）越小越好填最大，其餘填最小。
 */
export function getTierAtLeastBound(
  { min, max }: { min: string; max: string },
  ladderBound?: TierBound,
): TierBound {
  return ladderBound ?? (Number(min) < 0 && Number(max) <= 0 ? 'max' : 'min');
}

export interface TierSlotDescriptor {
  key: string;
  targetEl: HTMLElement;
  items: TierDropdownItemSpec[];
  onSelect: (item: TierDropdownItemSpec, mode?: 'min' | 'both' | 'max') => void;
  getCurrentValues?: () => { min: string; max: string };
}

export interface TierCategorySelectionTarget {
  slotKey?: string;
  groupIndex: number;
  filterIndex: number;
  bindingId?: string;
  availableTypes?: string[];
  currentCategory?: string;
}

let categorySelectionTarget: TierCategorySelectionTarget | null = null;

export function setTierCategorySelectionTarget(target: TierCategorySelectionTarget | null): void {
  categorySelectionTarget = target;
}

export function getTierCategorySelectionTarget(): TierCategorySelectionTarget | null {
  return categorySelectionTarget;
}

export function clearTierCategorySelectionTarget(): void {
  categorySelectionTarget = null;
}

/**
 * 集中管理所有活躍的 PoE 詞綴行 Teleport 槽位與 Tier 項目
 */
export const activeTierSlots = shallowRef<TierSlotDescriptor[]>([]);

/**
 * 由 DOM scanner 在掃描完成後同步槽位列表
 */
export function syncTierSlots(slots: TierSlotDescriptor[]): void {
  activeTierSlots.value = slots;
}

/**
 * 清空所有槽位（例如頁面切換或 teardown）
 */
export function clearTierSlots(): void {
  activeTierSlots.value = [];
}

/**
 * 以不可變陣列替換更新單一槽位描述，確保 shallowRef consumer 能感知變更
 */
export function upsertTierSlot(descriptor: TierSlotDescriptor): void {
  const current = activeTierSlots.value;
  const idx = current.findIndex((s) => s.key === descriptor.key);
  if (idx !== -1) {
    const next = [...current];
    next[idx] = descriptor;
    activeTierSlots.value = next;
  } else {
    activeTierSlots.value = [...current, descriptor];
  }
}

export type TierSlotRefreshHandler = (slotKey: string) => Promise<boolean> | boolean;

let refreshHandler: TierSlotRefreshHandler | null = null;

/**
 * 註冊 Tier domain 提供的槽位資料刷新函式 (由 common.ts 註冊)
 */
export function registerTierSlotRefresher(handler: TierSlotRefreshHandler | null): () => void {
  refreshHandler = handler;
  return () => {
    if (refreshHandler === handler) {
      refreshHandler = null;
    }
  };
}

/**
 * 依 stable slotKey 重新計算指定槽位的 domain snapshot 並更新 registry
 */
export async function refreshTierSlot(slotKey: string): Promise<boolean> {
  if (!refreshHandler) return false;
  return await refreshHandler(slotKey);
}

/**
 * 依 stable slotKey 刷新該槽位最新 domain snapshot，並開啟對應之原生 Reka Trigger
 */
export async function refreshAndReopenTierSlot(slotKey: string): Promise<boolean> {
  const refreshed = await refreshTierSlot(slotKey);
  if (!refreshed) return false;
  await nextTick();
  const trigger =
    document.querySelector<HTMLButtonElement>(`button[data-tier-slot-key="${slotKey}"]`) ||
    document.querySelector<HTMLButtonElement>(
      `.poexd-tier-trigger-slot[data-poexd-slot-key="${slotKey}"] button`,
    );
  if (trigger && trigger.isConnected) {
    trigger.click();
    return true;
  }
  return false;
}
