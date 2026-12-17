import type {
  PriceWatchRequest,
  PriceWatchResponse,
  PriceWatchSearchBody,
} from '@/utils/market-analytics';

export interface FakeListing {
  readonly amount: number | null;
  readonly currency: string;
}

/**
 * 假的官方市集：依查詢的精確通貨回傳刊登，記下每個收到的請求。
 * `extraTotal` 讓官方總數大於實際可抓到的刊登數（官方只回傳前面幾頁）。
 */
export function createFakeTradeMarket(listings: readonly FakeListing[], extraTotal = 0) {
  const requests: PriceWatchRequest[] = [];
  const byId = new Map<string, FakeListing>();
  let searchCount = 0;
  let nextStatus: number[] = [];

  const optionOf = (body: PriceWatchSearchBody): string | undefined =>
    (body.query as any).filters?.trade_filters?.filters?.price?.option;

  const send = async (request: PriceWatchRequest): Promise<PriceWatchResponse> => {
    requests.push(request);
    const status = nextStatus.shift();
    if (status !== undefined && status !== 200) return { status, body: { error: {} } };
    if (request.kind === 'search') {
      const option = optionOf(request.body);
      const matched = listings
        .filter((listing) => option === undefined || listing.currency === option)
        .sort((a, b) => (a.amount ?? 0) - (b.amount ?? 0));
      searchCount += 1;
      const ids = matched.map((listing, index) => {
        const id = `s${searchCount}-${index}`;
        byId.set(id, listing);
        return id;
      });
      return {
        status: 200,
        body: { id: `q${searchCount}`, result: ids, total: ids.length + extraTotal },
      };
    }
    return {
      status: 200,
      body: {
        result: request.ids.map((id) => {
          const listing = byId.get(id);
          return listing
            ? { id, listing: { price: { type: '~price', ...listing } }, item: { name: 'raw item' } }
            : null;
        }),
      },
    };
  };

  return {
    send,
    requests,
    /** 接下來的請求依序回應這些狀態碼（200 表示照常回應） */
    respondWith(...statuses: number[]) {
      nextStatus = statuses;
    },
  };
}

export const listingsOf = (currency: string, ...amounts: (number | null)[]): FakeListing[] =>
  amounts.map((amount) => ({ amount, currency }));
