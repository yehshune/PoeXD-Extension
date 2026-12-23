/**
 * 詞綴選擇器與官方表單的跨 world RPC 合約：讀取一個詞綴群組，或在同一筆請求內新增、改值、移除條件。
 * 每次都回傳寫入後的群組內容，選擇器以此為準，不自己另存一份清單。
 */

export interface StatGroupFilterEntry {
  statId: string;
  /** 外掛給這條條件的識別；尚未標記的條件為 null，不能從選擇器改動 */
  bindingId: string | null;
  category: string | null;
  modGroup: string | null;
  min: number | null;
  max: number | null;
}

export type StatFilterOp =
  | {
      kind: 'add';
      statId: string;
      category: string;
      modGroup?: string;
      min?: string;
      max?: string;
    }
  | { kind: 'update'; bindingId: string; min?: string; max?: string }
  | { kind: 'remove'; bindingId: string };

export interface StatGroupReadRequest {
  groupIndex: number;
}

export interface StatGroupApplyRequest {
  groupIndex: number;
  ops: StatFilterOp[];
}

export interface StatGroupResponse {
  /** 該位置的群組已不存在時為 null */
  filters: StatGroupFilterEntry[] | null;
  /** 每個群組的識別，依目前順序排列；群組移動位置後識別不變 */
  groupIds: string[];
}

export interface StatFilterRpcMethodMap {
  'stat-group.read': { request: StatGroupReadRequest; response: StatGroupResponse };
  'stat-group.apply': { request: StatGroupApplyRequest; response: StatGroupResponse };
}

type ValidationResult<T> = { ok: true; value: T } | { ok: false };

const INVALID: ValidationResult<never> = { ok: false };
const MAX_OPS = 2000;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isText = (value: unknown): value is string => typeof value === 'string' && value.length > 0;

const isOptionalText = (value: unknown): value is string | undefined =>
  value === undefined || typeof value === 'string';

const isNullableText = (value: unknown): value is string | null =>
  value === null || typeof value === 'string';

const isNullableNumber = (value: unknown): value is number | null =>
  value === null || (typeof value === 'number' && Number.isFinite(value));

const isGroupIndex = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0;

function isStatFilterOp(raw: unknown): raw is StatFilterOp {
  if (!isRecord(raw)) return false;
  if (raw.kind === 'remove') return isText(raw.bindingId);
  if (!isOptionalText(raw.min) || !isOptionalText(raw.max)) return false;
  if (raw.kind === 'update') return isText(raw.bindingId);
  return (
    raw.kind === 'add' &&
    isText(raw.statId) &&
    typeof raw.category === 'string' &&
    isOptionalText(raw.modGroup)
  );
}

function isStatGroupFilterEntry(raw: unknown): raw is StatGroupFilterEntry {
  return (
    isRecord(raw) &&
    isText(raw.statId) &&
    isNullableText(raw.bindingId) &&
    isNullableText(raw.category) &&
    isNullableText(raw.modGroup) &&
    isNullableNumber(raw.min) &&
    isNullableNumber(raw.max)
  );
}

function validateStatGroupResponse(raw: unknown): ValidationResult<StatGroupResponse> {
  if (!isRecord(raw)) return INVALID;
  const { filters, groupIds } = raw;
  if (!Array.isArray(groupIds) || !groupIds.every(isText)) return INVALID;
  if (filters === null) return { ok: true, value: { filters, groupIds } };
  return Array.isArray(filters) && filters.every(isStatGroupFilterEntry)
    ? { ok: true, value: { filters, groupIds } }
    : INVALID;
}

export const STAT_FILTER_RPC_CODECS = {
  'stat-group.read': {
    validateRequest(raw: unknown): ValidationResult<StatGroupReadRequest> {
      return isRecord(raw) && isGroupIndex(raw.groupIndex)
        ? { ok: true, value: { groupIndex: raw.groupIndex } }
        : INVALID;
    },
    validateResponse: validateStatGroupResponse,
  },
  'stat-group.apply': {
    validateRequest(raw: unknown): ValidationResult<StatGroupApplyRequest> {
      if (!isRecord(raw) || !isGroupIndex(raw.groupIndex) || !Array.isArray(raw.ops)) {
        return INVALID;
      }
      return raw.ops.length <= MAX_OPS && raw.ops.every(isStatFilterOp)
        ? { ok: true, value: { groupIndex: raw.groupIndex, ops: raw.ops } }
        : INVALID;
    },
    validateResponse: validateStatGroupResponse,
  },
};
