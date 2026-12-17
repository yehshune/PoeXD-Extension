/**
 * 價格追蹤經由 `marketAnalytics:command` 的指令（與 Sale Record 共用通道，見 messaging.ts）。
 * 內容一律在 Background 驗證後才執行。
 */
import type { PoeVersion } from '../trade-context';
import {
  normalizePriceWatchLabel,
  PRICE_WATCH_MAX_ID_LENGTH,
  parsePriceWatchEdit,
  parsePriceWatchTarget,
  type CreatePriceWatchInput,
  type PriceSample,
  type PriceWatch,
  type PriceWatchEdit,
} from './price-watch';
import type {
  PriceWatchChange,
  PriceWatchOverview,
  PriceWatchRunOutcome,
} from './price-watch-coordinator';
import type { PriceWatchRequest } from './price-watch-sampler';

export interface PriceWatchCommandMap {
  listPriceWatches: { request: undefined; result: PriceWatchOverview };
  createPriceWatch: { request: CreatePriceWatchInput; result: PriceWatch };
  editPriceWatch: {
    request: { readonly id: string; readonly edit: PriceWatchEdit };
    result: PriceWatch | undefined;
  };
  deletePriceWatch: { request: { readonly id: string }; result: number };
  listPriceSamples: { request: { readonly id: string }; result: PriceSample[] };
  samplePriceWatchNow: { request: { readonly id: string }; result: PriceWatchRunOutcome };
}

export type PriceWatchCommand = {
  [K in keyof PriceWatchCommandMap]: { type: K; request: PriceWatchCommandMap[K]['request'] };
}[keyof PriceWatchCommandMap];

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function parseId(request: unknown): string | undefined {
  if (!isObject(request) || typeof request.id !== 'string') return undefined;
  const id = request.id.trim();
  return id && id.length <= PRICE_WATCH_MAX_ID_LENGTH ? id : undefined;
}

function parseCreate(request: unknown): CreatePriceWatchInput | undefined {
  if (!isObject(request)) return undefined;
  const target = parsePriceWatchTarget(request.target);
  const label = normalizePriceWatchLabel(request.label);
  if (!target || label === undefined) return undefined;
  if (request.config === undefined) return { target, label };
  const config = parsePriceWatchEdit(request.config);
  return config ? { target, label, config } : undefined;
}

export function parsePriceWatchCommand(
  type: string,
  request: unknown,
): PriceWatchCommand | undefined {
  switch (type) {
    case 'listPriceWatches':
      return { type, request: undefined };
    case 'createPriceWatch': {
      const input = parseCreate(request);
      return input ? { type, request: input } : undefined;
    }
    case 'editPriceWatch': {
      const id = parseId(request);
      const edit = isObject(request) ? parsePriceWatchEdit(request.edit) : undefined;
      return id && edit ? { type, request: { id, edit } } : undefined;
    }
    case 'deletePriceWatch':
    case 'listPriceSamples':
    case 'samplePriceWatchNow': {
      const id = parseId(request);
      return id ? { type, request: { id } } : undefined;
    }
    default:
      return undefined;
  }
}

const PRICE_WATCH_CHANGE_TYPES: readonly string[] = ['priceWatches', 'priceSamples'];

export function isPriceWatchChange(change: unknown): change is PriceWatchChange {
  return isObject(change) && PRICE_WATCH_CHANGE_TYPES.includes(String(change.type));
}

/** Background → 市集分頁：這個分頁距離上一次市集請求多久 */
export interface PriceWatchProbe {
  readonly gameVersion: PoeVersion;
  /** 距離上一次完成的市集請求（或按下搜尋）多久；沒看過任何請求時為 null。還沒回應的請求要等完成才看得到 */
  readonly idleForMs: number | null;
}

/** Background → 市集分頁：代送一個價格追蹤的 `/search` 或 `/fetch` */
export interface PriceWatchRelayRequest {
  readonly gameVersion: PoeVersion;
  readonly league: string;
  readonly request: PriceWatchRequest;
}
