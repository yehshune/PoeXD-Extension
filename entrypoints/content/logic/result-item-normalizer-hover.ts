/**
 * PoE 2 符文覆寫（Rune Override）自訂即時懸停拆解卡（ADR-0027）。
 *
 * 取代延遲且難以掃讀的瀏覽器原生 `title`，掛載於 `document.body` 並設 `pointer-events: none`，
 * 確保絕不阻擋使用者點擊官方 `.s[data-field]` 欄位觸發官方排序。
 */
import { t, type I18nKey } from '@/utils/i18n';
import type {
  ArmourDefenseValues,
  ArmourNormalizedStats,
  CompletionCostBreakdown,
  NormalizedItemStats,
  SceptreNormalizedStats,
  WeaponNormalizedStats,
} from '@/utils/poe2-item-normalizer';
import {
  formatLocalizedPoe2ItemName,
  formatPrimaryCurrencyCost,
} from '@/utils/poe2-normalizer/display';
import { createSvgIcon, type SvgIconSpec } from '@/utils/safe-dom';

export const OVERRIDE_POPOVER_CLASS = 'poexd-override-popover';

export const LOCK_ICON_SVG: SvgIconSpec = {
  attrs: {
    width: '12',
    height: '12',
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': '1.75',
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    'aria-hidden': 'true',
  },
  paths: [
    'M7 11V7a5 5 0 0 1 10 0v4',
    'M5 11h14a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2Z',
  ],
};

const SLOT_I18N_KEYS: Record<string, I18nKey> = {
  two_hand_weapon: 'normalizer.slot.two_hand_weapon',
  one_hand_weapon: 'normalizer.slot.one_hand_weapon',
  offhand: 'normalizer.slot.offhand',
  body_armour: 'normalizer.slot.body_armour',
  helmet: 'normalizer.slot.helmet',
  gloves: 'normalizer.slot.gloves',
  boots: 'normalizer.slot.boots',
  accessory: 'normalizer.slot.accessory',
};

export function slotDisplayName(slot: string): string {
  return t(SLOT_I18N_KEYS[slot] ?? 'normalizer.slot.other');
}

function formatSigned(val: number): string {
  return val >= 0 ? `+${val}` : `${val}`;
}

function createTextEl(doc: Document, tag: string, className: string, text: string): HTMLElement {
  const el = doc.createElement(tag);
  el.className = className;
  el.textContent = text;
  return el;
}

function createKvRow(doc: Document, label: string, value: string, extraClass = ''): HTMLElement {
  const row = doc.createElement('div');
  row.className = extraClass
    ? `poexd-override-popover-kv ${extraClass}`
    : 'poexd-override-popover-kv';
  row.append(
    createTextEl(doc, 'span', 'poexd-override-popover-k', label),
    createTextEl(doc, 'span', 'poexd-override-popover-v', value),
  );
  return row;
}

function collectStatusTags(stats: NormalizedItemStats): string[] {
  const a = stats.socketAnalysis;
  const tags: string[] = [];
  if (a.isExceptional) tags.push(t('normalizer.hover.tagExceptional'));
  if (a.isCorrupted) tags.push(t('normalizer.hover.tagCorrupted'));
  if (a.isSanctified) tags.push(t('normalizer.hover.tagSanctified'));
  if (a.isMirrored) tags.push(t('normalizer.hover.tagMirrored'));
  if (a.hasFixedSockets) tags.push(t('normalizer.hover.tagFixedSockets'));
  if (a.hasNoSockets) tags.push(t('normalizer.hover.tagNoSockets'));
  return tags;
}

function appendCostSection(doc: Document, card: HTMLElement, cost: CompletionCostBreakdown): void {
  const sec = doc.createElement('div');
  sec.className = 'poexd-override-popover-section';
  sec.appendChild(
    createTextEl(doc, 'div', 'poexd-override-popover-kicker', t('normalizer.hover.costSection')),
  );

  if (cost.items.length === 0) {
    sec.appendChild(
      createTextEl(doc, 'div', 'poexd-override-popover-muted', t('normalizer.hover.readyToEquip')),
    );
  } else {
    for (const line of cost.items) {
      const priceText =
        line.totalPrimary !== undefined
          ? formatPrimaryCurrencyCost(line.totalPrimary, cost.primaryCurrency)
          : '—';
      sec.appendChild(
        createKvRow(doc, `${line.count}× ${formatLocalizedPoe2ItemName(line.name)}`, priceText),
      );
    }
  }

  const formatTotalWithHint = (
    primaryAmount: number,
    readable: { amount: number; currency: string } | undefined,
  ): string => {
    const primaryText = formatPrimaryCurrencyCost(primaryAmount, cost.primaryCurrency);
    if (!readable) return primaryText;
    return `${primaryText} (≈ ${formatPrimaryCurrencyCost(readable.amount, readable.currency)})`;
  };

  if (cost.listedPrimary !== undefined && cost.effectivePrimary !== undefined) {
    const totals = doc.createElement('div');
    totals.className = 'poexd-override-popover-totals';
    totals.append(
      createKvRow(
        doc,
        t('normalizer.hover.listedPrice'),
        formatPrimaryCurrencyCost(cost.listedPrimary, cost.primaryCurrency),
        'poexd-override-popover-kv--muted',
      ),
      createKvRow(
        doc,
        t('normalizer.hover.effectiveCost'),
        formatTotalWithHint(cost.effectivePrimary, cost.readableEffective),
        'poexd-override-popover-kv--strong',
      ),
    );
    sec.appendChild(totals);
  } else if (cost.totalPrimary > 0) {
    const totals = doc.createElement('div');
    totals.className = 'poexd-override-popover-totals';
    totals.append(
      createKvRow(
        doc,
        t('normalizer.hover.completionCost'),
        formatTotalWithHint(cost.totalPrimary, cost.readableTotal),
        'poexd-override-popover-kv--strong',
      ),
    );
    sec.appendChild(totals);
  }

  if (cost.unpricedItems.length > 0) {
    sec.appendChild(
      createTextEl(
        doc,
        'div',
        'poexd-override-popover-warn',
        t('normalizer.hover.unpricedNote', {
          items: cost.unpricedItems.map(formatLocalizedPoe2ItemName).join(', '),
        }),
      ),
    );
  }

  card.appendChild(sec);
}

function appendStatsRows(doc: Document, sec: HTMLElement, stats: NormalizedItemStats): void {
  if (stats.type === 'weapon') {
    const w = stats as WeaponNormalizedStats;
    const cleanDetail = t('normalizer.hover.weaponSplit', {
      dps: w.clean.dps,
      pdps: w.clean.pdps,
      edps: w.clean.edps,
    });
    const potDetail = `${w.potential.dps} DPS (${formatSigned(w.potential.diffDps)})`;
    sec.append(
      createKvRow(
        doc,
        t('normalizer.hover.cleanBase'),
        cleanDetail,
        'poexd-override-popover-kv--muted',
      ),
      createKvRow(
        doc,
        t('normalizer.hover.afterOverride'),
        potDetail,
        w.potential.diffDps < 0
          ? 'poexd-override-popover-kv--down'
          : 'poexd-override-popover-kv--accent',
      ),
      createKvRow(
        doc,
        t('normalizer.hover.dphLabel'),
        `${w.clean.dph} → ${w.potential.dph}`,
        'poexd-override-popover-kv--muted',
      ),
    );
    return;
  }

  if (stats.type === 'armour') {
    const a = stats as ArmourNormalizedStats;
    if (!a.isPureWard) {
      const formatDefTotal = (bucket: ArmourDefenseValues): string => {
        const parts: string[] = [];
        if (bucket.armour > 0) parts.push(`${t('normalizer.hover.arShort')} ${bucket.armour}`);
        if (bucket.evasion > 0) parts.push(`${t('normalizer.hover.evShort')} ${bucket.evasion}`);
        if (bucket.energyShield > 0) {
          parts.push(`${t('normalizer.hover.esShort')} ${bucket.energyShield}`);
        }
        return parts.length > 1
          ? `${bucket.totalDefense} (${parts.join(' / ')})`
          : `${bucket.totalDefense}`;
      };
      sec.append(
        createKvRow(
          doc,
          t('normalizer.hover.cleanBase'),
          formatDefTotal(a.clean),
          'poexd-override-popover-kv--muted',
        ),
        createKvRow(
          doc,
          t('normalizer.hover.afterOverride'),
          `${formatDefTotal(a.potential)} (${formatSigned(a.potential.diffTotalDefense)})`,
          a.potential.diffTotalDefense < 0
            ? 'poexd-override-popover-kv--down'
            : 'poexd-override-popover-kv--accent',
        ),
      );
    }
    if (a.current.ward > 0 || a.potential.ward > 0) {
      sec.append(
        createKvRow(
          doc,
          t('normalizer.hover.wardLabel'),
          `${a.clean.ward} → ${a.potential.ward} (${formatSigned(a.potential.diffWard)})`,
          a.potential.diffWard < 0
            ? 'poexd-override-popover-kv--down'
            : 'poexd-override-popover-kv--accent',
        ),
      );
    }
    if (a.hasShieldBlock) {
      sec.append(
        createKvRow(
          doc,
          t('normalizer.hover.blockLabel'),
          `${a.clean.block}% → ${a.potential.block}% (${formatSigned(a.potential.diffBlock)})`,
          a.potential.diffBlock < 0
            ? 'poexd-override-popover-kv--down'
            : 'poexd-override-popover-kv--accent',
        ),
      );
    }
    return;
  }

  const s = stats as SceptreNormalizedStats;
  sec.append(
    createKvRow(
      doc,
      t('normalizer.hover.spiritLabel'),
      `${s.clean.spirit} → ${s.potential.spirit} (${formatSigned(s.potential.diffSpirit)})`,
      s.potential.diffSpirit < 0
        ? 'poexd-override-popover-kv--down'
        : 'poexd-override-popover-kv--accent',
    ),
  );
}

export function buildOverridePopoverElement(
  doc: Document,
  stats: NormalizedItemStats,
  fieldLabel: string,
  targetText: string,
  diffText: string,
): HTMLElement {
  const card = doc.createElement('div');
  card.className = OVERRIDE_POPOVER_CLASS;
  card.setAttribute('role', 'tooltip');

  const analysis = stats.socketAnalysis;
  const isDown = diffText.startsWith('-');

  // 1. Header: 標題 + 增減幅度 + 狀態標籤
  const header = doc.createElement('div');
  header.className = 'poexd-override-popover-header';
  const headerRow = doc.createElement('div');
  headerRow.className = 'poexd-override-popover-header-row';
  headerRow.append(
    createTextEl(doc, 'span', 'poexd-override-popover-title', `${fieldLabel} ${targetText}`),
    createTextEl(
      doc,
      'span',
      isDown
        ? 'poexd-override-popover-delta poexd-override-popover-delta--down'
        : 'poexd-override-popover-delta',
      diffText,
    ),
  );
  header.appendChild(headerRow);

  const tags = collectStatusTags(stats);
  if (tags.length > 0) {
    const tagsEl = doc.createElement('div');
    tagsEl.className = 'poexd-override-popover-tags';
    for (const tag of tags) {
      tagsEl.appendChild(createTextEl(doc, 'span', 'poexd-override-popover-tag', tag));
    }
    header.appendChild(tagsEl);
  }
  card.appendChild(header);

  // 2. Meta: 部位 · 孔數 · 品質（單區塊緊湊摘要，無多餘圓點前綴）
  const metaSec = doc.createElement('div');
  metaSec.className = 'poexd-override-popover-meta';
  const baseSocketText =
    stats.filledSocketsCount > 0
      ? t('normalizer.hover.socketsSummary', {
          current: stats.socketsCount,
          filled: stats.filledSocketsCount,
        })
      : t('normalizer.hover.socketsEmpty', {
          current: stats.socketsCount,
        });
  const socketPart = `${baseSocketText}${
    analysis.canAddSockets
      ? t('normalizer.hover.socketsExpand', { target: analysis.targetSockets })
      : ''
  }`;
  const actualQuality = stats.currentQuality ?? stats.baselineQuality;
  const qualityPart =
    stats.targetQuality !== actualQuality
      ? t('normalizer.hover.quality', {
          base: actualQuality,
          target: stats.targetQuality,
        })
      : t('normalizer.hover.qualitySingle', { base: actualQuality });
  metaSec.textContent = `${slotDisplayName(analysis.slot)} · ${socketPart} · ${qualityPart}`;
  card.appendChild(metaSec);

  // 3. Plan & Clean -> Potential comparison
  const planSec = doc.createElement('div');
  planSec.className = 'poexd-override-popover-section';
  planSec.appendChild(
    createTextEl(doc, 'div', 'poexd-override-popover-kicker', t('normalizer.hover.plan')),
  );
  const planSummary =
    stats.plan.length > 0
      ? stats.plan.map((p) => `${p.count}× ${formatLocalizedPoe2ItemName(p.name)}`).join(' + ')
      : t('normalizer.hover.planNone');
  planSec.appendChild(createTextEl(doc, 'div', 'poexd-override-popover-plan', planSummary));

  if (analysis.lockedSockets > 0) {
    const lockedEl = doc.createElement('div');
    lockedEl.className = 'poexd-override-popover-warn poexd-override-popover-lock-row';
    const lockedLabel = t('normalizer.hover.lockedList', { count: analysis.lockedSockets });
    const names =
      analysis.lockedAugmentNames.length > 0
        ? `: ${analysis.lockedAugmentNames.map(formatLocalizedPoe2ItemName).join(', ')}`
        : '';
    const textSpan = doc.createElement('span');
    textSpan.textContent = `${lockedLabel}${names}`;
    lockedEl.append(createSvgIcon(LOCK_ICON_SVG, doc), textSpan);
    planSec.appendChild(lockedEl);
  }

  const statsWrap = doc.createElement('div');
  statsWrap.className = 'poexd-override-popover-stats';
  appendStatsRows(doc, statsWrap, stats);
  planSec.appendChild(statsWrap);
  card.appendChild(planSec);

  // 4. Completion & Effective Cost Ledger
  if (stats.completionCost) {
    appendCostSection(doc, card, stats.completionCost);
  }

  return card;
}

export function removeOverrideHoverPopover(doc: Document): void {
  doc.querySelectorAll(`.${OVERRIDE_POPOVER_CLASS}`).forEach((el) => el.remove());
}

export function showOverrideHoverPopover(
  doc: Document,
  anchor: HTMLElement,
  stats: NormalizedItemStats,
  fieldLabel: string,
  targetText: string,
  diffText: string,
): HTMLElement {
  removeOverrideHoverPopover(doc);
  const popover = buildOverridePopoverElement(doc, stats, fieldLabel, targetText, diffText);
  doc.body?.appendChild(popover);

  const rect =
    typeof anchor.getBoundingClientRect === 'function' ? anchor.getBoundingClientRect() : null;
  if (rect) {
    const win = doc.defaultView;
    const vw = win?.innerWidth ?? 1280;
    const vh = win?.innerHeight ?? 800;
    const width = popover.offsetWidth || 280;
    const height = popover.offsetHeight || 180;
    const left = Math.max(8, Math.min(vw - width - 8, rect.left));
    const preferBelow = rect.bottom + 8 + height <= vh;
    const top = preferBelow ? rect.bottom + 4 : Math.max(8, rect.top - height - 4);
    popover.style.left = `${Math.round(left)}px`;
    popover.style.top = `${Math.round(top)}px`;
  }

  return popover;
}
