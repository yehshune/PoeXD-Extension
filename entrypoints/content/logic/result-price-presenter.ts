/**
 * 結果列價格換算內部 adapter。
 *
 * 價格原始資料直接讀取共用 `TradeResultCache`，不再私自保存 `rawItemsMap` 或重複解析 `/fetch`。
 */
import { getActiveDisplayLocale, t } from '@/utils/i18n';
import {
  resolveConvertedPriceBreakdown,
  type ConvertedPriceBreakdown,
} from '@/utils/converted-price-tooltip';
import {
  createResultPriceComparisons,
  formatConvertedAmount,
  getPriceComparisonCurrency,
  type ConversionCurrency,
  type CurrencyRateSnapshot,
  type ListingPrice,
  type PriceComparison,
} from '@/utils/price-comparison';
import type { PoeVersion } from '@/utils/trade-context';
import type { TradeResultCache } from '@/utils/trade-result-cache';
import { TRADE_RESULTS_SELECTOR } from '@/utils/trade-results-root';
import type { ResultEnhancementHostPort, ResultFetchBatch } from './result-enhancement-host-port';
import {
  ensureResultEnhancementStyle,
  removeResultEnhancementStyle,
} from './result-enhancement-styles';
import { bindResultHoverCard, removeResultHoverCard } from './result-hover-card';
import { collectResultRows, resolveMappedRowId } from './result-left-actions';

type RawListingPrice = {
  price?: {
    amount?: number;
    currency?: string;
  };
};

export class ResultPricePresenterAdapter {
  private displayEnabled = true;
  private conversionCurrency: ConversionCurrency = 'auto';
  private disposed = false;
  private scopeActive = true;
  private activeSearchId?: string;
  private activeLeague?: string;
  private comparisons: Record<string, PriceComparison> = {};
  private latestRates?: CurrencyRateSnapshot;
  private ratesLeague?: string;

  constructor(
    private readonly version: PoeVersion,
    private readonly port: ResultEnhancementHostPort,
    private readonly cache: TradeResultCache,
  ) {}

  private isSupported(): boolean {
    return this.port.getPageContext().isPriceConversionSupported;
  }

  /** 目前網域支援匯率換算（僅國際服），供價格與性價比排序判斷，不受行內顯示開關影響。 */
  isPriceAvailable(): boolean {
    return !this.disposed && this.isSupported();
  }

  /**
   * 取得目前快取的匯率快照（供價格排序與 PoE 2 符文覆寫計算補裝成本與落地總成本）。
   * 只回傳屬於 `league`（省略時為目前搜尋所在聯盟）的快照，避免拿別的聯盟換算；
   * 宿主在新一批結果交給本模組前後各取一次並比較，判斷匯率是否真的變了。
   */
  getLatestRates(league = this.activeLeague): CurrencyRateSnapshot | undefined {
    if (!this.isPriceAvailable() || !this.scopeActive) return undefined;
    if (league !== undefined && this.ratesLeague !== league) return undefined;
    return this.latestRates;
  }

  /** 是否在官方結果列行內渲染 `≈` 換算標籤。 */
  private isDisplayEnabled(): boolean {
    return this.isPriceAvailable() && this.displayEnabled;
  }

  private resetSessionState(): void {
    this.activeSearchId = undefined;
    this.activeLeague = undefined;
    this.comparisons = {};
    this.latestRates = undefined;
    this.ratesLeague = undefined;
    this.removePriceComparisons();
  }

  async onFetchBatch(batch: ResultFetchBatch): Promise<void> {
    if (!this.isPriceAvailable() || !batch.league || !this.scopeActive) return;

    const isSameSearch = !batch.isNewSearch && batch.searchId === this.activeSearchId;
    if (!isSameSearch) {
      this.activeSearchId = batch.searchId;
      this.comparisons = {};
      this.removePriceComparisons();
    }

    this.activeLeague = batch.league;
    if (isSameSearch && this.latestRates && this.ratesLeague === batch.league) {
      if (this.displayEnabled) this.applyComparisonsForResults(batch.results, this.latestRates);
    } else {
      await this.loadAndApply(batch.results, batch.searchId, batch.league);
    }
  }

  async setDisplayEnabled(
    enabled: boolean,
    conversionCurrency: ConversionCurrency = this.conversionCurrency,
  ): Promise<void> {
    this.displayEnabled = enabled;
    if (conversionCurrency !== this.conversionCurrency) {
      this.conversionCurrency = conversionCurrency;
      this.comparisons = {};
      this.removePriceComparisons();
    }
    if (!this.isDisplayEnabled() || !this.scopeActive) {
      this.comparisons = {};
      this.removePriceComparisons();
      return;
    }
    if (this.activeSearchId && this.activeLeague) {
      const cached = this.cache.entriesForSearch(this.activeSearchId);
      if (cached.length > 0) {
        if (this.latestRates && this.ratesLeague === this.activeLeague) {
          this.applyComparisonsForResults(cached, this.latestRates);
        } else {
          await this.loadAndApply(cached, this.activeSearchId, this.activeLeague);
        }
      }
    }
  }

  onScopeActiveChange(active: boolean): void {
    if (active === this.scopeActive) return;
    this.scopeActive = active;
    if (!active) {
      this.resetSessionState();
    }
  }

  apply(container: Element): void {
    if (!this.isDisplayEnabled() || !this.scopeActive) return;
    let rendered = false;
    collectResultRows(container).forEach((row) => {
      const resultId = resolveMappedRowId(row, this.comparisons);
      if (!resultId) return;
      const price = row.querySelector('.price');
      if (!price) return;
      const priceField = price.querySelector('[data-field="price"]');
      if (!priceField) return;
      const comparison = this.comparisons[resultId];
      let annotation = price.querySelector<HTMLElement>('.poexd-price-comparison');
      if (!annotation) {
        annotation = this.port.doc.createElement('span');
        annotation.className = 'poexd-price-comparison';
        priceField.insertAdjacentElement('afterend', annotation);
      }
      renderPriceComparison(this.port.doc, annotation, comparison, this.version, {
        rates: this.latestRates,
        price: this.readListingPrice(resultId),
      });
      rendered = true;
    });
    if (rendered || Object.keys(this.comparisons).length > 0) {
      ensureResultEnhancementStyle('price-comparison', this.port.doc);
    }
  }

  refreshLocale(): void {
    if (!this.isDisplayEnabled() || !this.scopeActive) return;
    const root = this.port.doc.querySelector(TRADE_RESULTS_SELECTOR);
    if (root) this.apply(root);
  }

  cleanup(): void {
    this.disposed = true;
    this.displayEnabled = false;
    this.resetSessionState();
    removeResultEnhancementStyle('price-comparison', this.port.doc);
    removeResultEnhancementStyle('hover-card', this.port.doc);
  }

  /**
   * 取得換算為統一主基準幣（Primary Currency）的金額數值，供價格／性價比排序使用。
   * 國際服常駐啟用，僅在非國際服、非一般搜尋、尚未取得匯率或該物品無標價時回傳 undefined。
   */
  getPrimaryPrice(resultId: string): number | undefined {
    const rates = this.getLatestRates();
    if (!rates) return undefined;
    const price = this.readListingPrice(resultId);
    if (!price) return undefined;

    if (rates.primary && price.currency.toLowerCase() === rates.primary.toLowerCase()) {
      return price.amount;
    }

    const rate = rates.rates[price.currency] ?? rates.rates[price.currency.toLowerCase()];
    if (typeof rate !== 'number' || !Number.isFinite(rate) || rate <= 0) return undefined;
    return price.amount * rate;
  }

  /** 從共用快取讀出有效標價（正的有限數值與幣別），否則 undefined */
  private readListingPrice(resultId: string): ListingPrice | undefined {
    const listing = this.cache.get(resultId)?.listing as RawListingPrice | undefined;
    const price = listing?.price;
    if (
      !price ||
      typeof price.amount !== 'number' ||
      !Number.isFinite(price.amount) ||
      price.amount <= 0 ||
      typeof price.currency !== 'string'
    ) {
      return undefined;
    }
    return { amount: price.amount, currency: price.currency };
  }

  private applyComparisonsForResults(results: readonly unknown[], snapshot: CurrencyRateSnapshot) {
    Object.assign(
      this.comparisons,
      createResultPriceComparisons(this.version, snapshot, [...results], this.conversionCurrency),
    );
    const root = this.port.doc.querySelector(TRADE_RESULTS_SELECTOR);
    if (root) this.apply(root);
  }

  private async loadAndApply(results: readonly unknown[], searchId: string, league: string) {
    const snapshot = await this.port.loadRates(league);
    if (
      !snapshot ||
      !this.isPriceAvailable() ||
      !this.scopeActive ||
      searchId !== this.activeSearchId
    ) {
      return;
    }
    this.latestRates = snapshot;
    this.ratesLeague = league;
    if (this.displayEnabled) this.applyComparisonsForResults(results, snapshot);
  }

  private removePriceComparisons(): void {
    if (this.port.doc.querySelector(`.${CONVERTED_PRICE_CARD_CLASS}`)) {
      removeResultHoverCard(this.port.doc);
    }
    this.port.doc
      .querySelectorAll(`${TRADE_RESULTS_SELECTOR} .poexd-price-comparison`)
      .forEach((element) => element.remove());
  }
}

const CONVERTED_PRICE_CARD_CLASS = 'poexd-converted-price-card';

/** 換算價對照卡：每種主要通貨一行（圖示、金額、名稱），最下方為匯率來源 */
function buildConvertedPriceCard(doc: Document, breakdown: ConvertedPriceBreakdown): HTMLElement {
  const card = doc.createElement('div');
  card.className = CONVERTED_PRICE_CARD_CLASS;
  for (const row of breakdown.rows) {
    const line = doc.createElement('div');
    line.className = `${CONVERTED_PRICE_CARD_CLASS}-row`;
    const icon = doc.createElement('img');
    icon.src = row.icon;
    icon.alt = '';
    const text = doc.createElement('span');
    text.textContent = `${row.amount} ${row.label}`;
    line.append(icon, text);
    card.appendChild(line);
  }
  const source = doc.createElement('div');
  source.className = `${CONVERTED_PRICE_CARD_CLASS}-source`;
  source.textContent = breakdown.source;
  card.appendChild(source);
  return card;
}

function renderPriceComparison(
  doc: Document,
  annotation: HTMLElement,
  comparison: PriceComparison,
  version: PoeVersion,
  source: { rates: CurrencyRateSnapshot | undefined; price: ListingPrice | undefined },
) {
  const currencyMeta = getPriceComparisonCurrency(comparison.currency, version);
  const currencyName = t(currencyMeta.labelKey);
  const amount = formatConvertedAmount(comparison.amount, getActiveDisplayLocale());
  const icon = doc.createElement('img');
  icon.className = 'poexd-price-comparison-icon';
  icon.src = currencyMeta.icon;
  icon.alt = currencyName;
  bindResultHoverCard(
    annotation,
    () => {
      const breakdown = source.price
        ? resolveConvertedPriceBreakdown(
            version,
            source.rates,
            source.price,
            getActiveDisplayLocale(),
            t,
          )
        : undefined;
      return breakdown ? buildConvertedPriceCard(doc, breakdown) : null;
    },
    { preferBelow: true },
  );
  annotation.replaceChildren(doc.createTextNode(`≈ ${amount}`), icon);
}
