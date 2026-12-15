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

function appendThreeStageRows(
  doc: Document,
  sec: HTMLElement,
  opts: {
    rawText: string;
    runeText: string;
    finalText: string;
    showRuneRow: boolean;
    targetQuality: number;
    isDown: boolean;
  },
): void {
  const accentClass = opts.isDown
    ? 'poexd-override-popover-kv--down'
    : 'poexd-override-popover-kv--accent';
  const showQualRow = opts.targetQuality > 0;
  sec.appendChild(
    createKvRow(
      doc,
      t('normalizer.hover.stageRaw'),
      opts.rawText,
      'poexd-override-popover-kv--muted',
    ),
  );
  if (opts.showRuneRow) {
    sec.appendChild(
      createKvRow(
        doc,
        t('normalizer.hover.stageRune'),
        opts.runeText,
        showQualRow ? '' : accentClass,
      ),
    );
  }
  if (showQualRow) {
    sec.appendChild(
      createKvRow(
        doc,
        t('normalizer.hover.stageQuality', { qual: opts.targetQuality }),
        opts.finalText,
        accentClass,
      ),
    );
  }
}

function appendStatsRows(doc: Document, sec: HTMLElement, stats: NormalizedItemStats): void {
  if (stats.type === 'weapon') {
    const w = stats as WeaponNormalizedStats;
    const raw = w.rawBase ?? w.clean;
    const rune = w.afterRune ?? w.potential;
    const final = w.potential;
    const showRuneRow = w.plan.length > 0 || rune.dps !== raw.dps || rune.pdps !== raw.pdps;
    const showQualRow = w.targetQuality > 0;
    const accentMod =
      final.diffDps < 0 ? 'poexd-override-stage-row--down' : 'poexd-override-stage-row--accent';

    const grid = doc.createElement('div');
    grid.className = 'poexd-override-stage-grid';

    const appendGridRow = (cells: readonly [string, string, string, string], cls: string) => {
      const row = doc.createElement('div');
      row.className = `poexd-override-stage-row ${cls}`;
      cells.forEach((text, idx) => {
        row.appendChild(
          createTextEl(
            doc,
            'span',
            idx === 0 ? 'poexd-override-stage-k' : 'poexd-override-stage-v',
            text,
          ),
        );
      });
      grid.appendChild(row);
    };

    appendGridRow(
      [
        '',
        t('normalizer.hover.colDps'),
        t('normalizer.hover.colPdps'),
        t('normalizer.hover.colPdph'),
      ],
      'poexd-override-stage-row--head',
    );
    appendGridRow(
      [t('normalizer.hover.stageRaw'), `${raw.dps}`, `${raw.pdps}`, `${raw.pdph}`],
      'poexd-override-stage-row--muted',
    );
    if (showRuneRow) {
      appendGridRow(
        [t('normalizer.hover.stageRune'), `${rune.dps}`, `${rune.pdps}`, `${rune.pdph}`],
        showQualRow ? '' : accentMod,
      );
    }
    if (showQualRow) {
      appendGridRow(
        [
          t('normalizer.hover.stageQuality', { qual: w.targetQuality }),
          `${final.dps}`,
          `${final.pdps}`,
          `${final.pdph}`,
        ],
        accentMod,
      );
    }
    sec.appendChild(grid);

    const dphText = raw.dph !== final.dph ? `${raw.dph} → ${final.dph}` : `${final.dph}`;
    const apsText = raw.aps !== final.aps ? `${raw.aps} → ${final.aps}` : `${final.aps}`;
    sec.appendChild(
      createTextEl(
        doc,
        'div',
        'poexd-override-stage-meta',
        t('normalizer.hover.weaponMeta', { dph: dphText, aps: apsText }),
      ),
    );
    if (final.edps > 0) {
      sec.appendChild(
        createTextEl(
          doc,
          'div',
          'poexd-override-stage-meta',
          t('normalizer.hover.weaponElemMeta', { edps: final.edps, edph: final.edph }),
        ),
      );
    }
    return;
  }

  if (stats.type === 'armour') {
    const a = stats as ArmourNormalizedStats;
    const raw = a.rawBase ?? a.clean;
    const rune = a.afterRune ?? a.potential;
    const final = a.potential;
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
      appendThreeStageRows(doc, sec, {
        rawText: formatDefTotal(raw),
        runeText: formatDefTotal(rune),
        finalText: formatDefTotal(final),
        showRuneRow: a.plan.length > 0 || rune.totalDefense !== raw.totalDefense,
        targetQuality: a.targetQuality,
        isDown: final.diffTotalDefense < 0,
      });
    }
    if (a.current.ward > 0 || final.ward > 0) {
      if (a.isPureWard) {
        appendThreeStageRows(doc, sec, {
          rawText: `${raw.ward}`,
          runeText: `${rune.ward}`,
          finalText: `${final.ward}`,
          showRuneRow: a.plan.length > 0 || rune.ward !== raw.ward,
          targetQuality: a.targetQuality,
          isDown: final.diffWard < 0,
        });
      } else {
        const wardSteps =
          a.targetQuality > 0 && rune.ward !== raw.ward
            ? `${raw.ward} → ${rune.ward} → ${final.ward}`
            : `${raw.ward} → ${final.ward}`;
        sec.appendChild(
          createKvRow(
            doc,
            t('normalizer.hover.wardLabel'),
            wardSteps,
            final.diffWard < 0
              ? 'poexd-override-popover-kv--down'
              : 'poexd-override-popover-kv--accent',
          ),
        );
      }
    }
    if (a.hasShieldBlock) {
      sec.appendChild(
        createKvRow(
          doc,
          t('normalizer.hover.blockLabel'),
          `${raw.block}% → ${final.block}% (${formatSigned(final.diffBlock)})`,
          final.diffBlock < 0
            ? 'poexd-override-popover-kv--down'
            : 'poexd-override-popover-kv--accent',
        ),
      );
    }
    return;
  }

  const s = stats as SceptreNormalizedStats;
  const accentClass =
    s.potential.diffSpirit < 0
      ? 'poexd-override-popover-kv--down'
      : 'poexd-override-popover-kv--accent';
  // 權杖品質不影響精魂，拆解卡僅呈現淨底子與覆寫後（不顯示品質階梯）
  sec.appendChild(
    createKvRow(
      doc,
      t('normalizer.hover.cleanBase'),
      `${s.clean.spirit}`,
      'poexd-override-popover-kv--muted',
    ),
  );
  if (s.plan.length > 0 || s.potential.spirit !== s.clean.spirit) {
    sec.appendChild(
      createKvRow(doc, t('normalizer.hover.afterOverride'), `${s.potential.spirit}`, accentClass),
    );
  }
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
  metaSec.textContent =
    stats.type === 'sceptre'
      ? `${slotDisplayName(analysis.slot)} · ${socketPart}`
      : `${slotDisplayName(analysis.slot)} · ${socketPart} · ${qualityPart}`;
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

interface RectLike {
  left: number;
  right: number;
  top: number;
  bottom: number;
  width: number;
  height: number;
}

/**
 * 將結構化說明文字（段落以空行分隔、標題與選項欄位以 `｜` 分隔）轉為具階層的卡片 DOM，
 * 供武器／防具目標符文的 `?` 說明提示使用。
 */
export function renderStructuredHelpTooltip(
  doc: Document,
  container: HTMLElement,
  text: string,
): void {
  container.replaceChildren();
  const blocks = text
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean);

  for (const block of blocks) {
    const lines = block
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) continue;

    const section = doc.createElement('div');
    section.className = 'poexd-help-section';

    const headParts = lines[0].split('｜');
    const head = doc.createElement('div');
    head.className = 'poexd-help-head';
    head.appendChild(createTextEl(doc, 'span', 'poexd-help-title', headParts[0].trim()));
    if (headParts[1]) {
      head.appendChild(createTextEl(doc, 'span', 'poexd-help-tier', headParts[1].trim()));
    }
    section.appendChild(head);

    if (lines.length > 1) {
      const list = doc.createElement('div');
      list.className = 'poexd-help-list';
      for (const line of lines.slice(1)) {
        const parts = line.split('｜');
        if (parts.length >= 2) {
          const item = doc.createElement('div');
          item.className = 'poexd-help-item';
          item.append(
            createTextEl(doc, 'div', 'poexd-help-item-title', parts[0].trim()),
            createTextEl(doc, 'div', 'poexd-help-item-desc', parts[1].trim()),
          );
          if (parts[2]) {
            item.appendChild(createTextEl(doc, 'div', 'poexd-help-item-meta', parts[2].trim()));
          }
          list.appendChild(item);
        } else {
          list.appendChild(createTextEl(doc, 'div', 'poexd-help-note', line));
        }
      }
      section.appendChild(list);
    }

    container.appendChild(section);
  }
}

function overlapArea(
  left: number,
  top: number,
  width: number,
  height: number,
  other: RectLike | null,
): number {
  if (!other || other.width <= 0 || other.height <= 0) return 0;
  const x = Math.max(0, Math.min(left + width, other.right) - Math.max(left, other.left));
  const y = Math.max(0, Math.min(top + height, other.bottom) - Math.max(top, other.top));
  return x * y;
}

function clampCoord(val: number, min: number, max: number): number {
  return max < min ? min : Math.max(min, Math.min(max, val));
}

function findRowTitleRect(anchor: HTMLElement): RectLike | null {
  const row = anchor.closest?.('.row');
  if (!row) return null;
  const titleEl = row.querySelector<HTMLElement>(
    '.itemHeader, .item-popup__header, .itemName, .itemBoxContent .header',
  );
  if (!titleEl || typeof titleEl.getBoundingClientRect !== 'function') return null;
  const r = titleEl.getBoundingClientRect();
  return r.width > 0 && r.height > 0 ? r : null;
}

export function removeOverrideHoverPopover(doc: Document): void {
  doc.querySelectorAll(`.${OVERRIDE_POPOVER_CLASS}`).forEach((el) => el.remove());
}

function findProtectedAnchorRect(anchor: HTMLElement, fallback: RectLike): RectLike {
  const fieldEl = anchor.closest?.('[data-field]');
  if (!fieldEl || typeof fieldEl.getBoundingClientRect !== 'function') return fallback;
  const r = fieldEl.getBoundingClientRect();
  return r.width > 0 && r.height > 0 ? r : fallback;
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
    const margin = 8;
    const vGap = 8;
    const hGap = 12;
    const width = popover.offsetWidth || 280;
    const height = popover.offsetHeight || 180;
    const anchorBox = findProtectedAnchorRect(anchor, rect);
    const titleRect = findRowTitleRect(anchor);
    const isCompact = Boolean(anchor.closest?.('.results.compact'));
    const nearRightEdge = anchorBox.right > vw - width - margin;

    const belowLeft = clampCoord(
      nearRightEdge ? anchorBox.right - width : anchorBox.left,
      margin,
      vw - width - margin,
    );
    const sideTop = clampCoord(anchorBox.top - 8, margin, vh - height - margin);

    const candidates = isCompact
      ? [
          // Compact 版型錨點在列右上角：優先放錨點左側，避開右邊界與標題
          { left: anchorBox.left - width - hGap, top: sideTop },
          { left: belowLeft, top: anchorBox.bottom + vGap },
          { left: anchorBox.right + hGap, top: sideTop },
          { left: belowLeft, top: anchorBox.top - height - vGap },
        ]
      : [
          // Default 版型錨點在物品底部：優先放下方，再放右側（避開左側物品卡片本體與標題）
          { left: belowLeft, top: anchorBox.bottom + vGap },
          { left: anchorBox.right + hGap, top: sideTop },
          { left: anchorBox.left - width - hGap, top: sideTop },
          { left: belowLeft, top: anchorBox.top - height - vGap },
        ];

    let best = candidates[0];
    let bestScore = Number.POSITIVE_INFINITY;

    for (let i = 0; i < candidates.length; i += 1) {
      const c = candidates[i];
      const overflowX = Math.max(0, margin - c.left) + Math.max(0, c.left + width - (vw - margin));
      const overflowY = Math.max(0, margin - c.top) + Math.max(0, c.top + height - (vh - margin));
      const clampedLeft = clampCoord(c.left, margin, vw - width - margin);
      const clampedTop = clampCoord(c.top, margin, vh - height - margin);
      const anchorHit = overlapArea(clampedLeft, clampedTop, width, height, anchorBox);
      const titleHit = overlapArea(clampedLeft, clampedTop, width, height, titleRect);

      // 權重：不蓋該欄位與錨點 > 不超出視窗 > 不蓋該行標題 > 維持偏好方向順序
      const score =
        (anchorHit > 0 ? 1e9 + anchorHit : 0) +
        (overflowX + overflowY > 0 ? 1e6 + (overflowX + overflowY) * 100 : 0) +
        (titleHit > 0 ? 1e3 + titleHit : 0) +
        i;

      if (score < bestScore) {
        bestScore = score;
        best = { left: clampedLeft, top: clampedTop };
      }
    }

    popover.style.left = `${Math.round(best.left)}px`;
    popover.style.top = `${Math.round(best.top)}px`;
  }

  return popover;
}
