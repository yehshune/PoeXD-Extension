/**
 * PoE 2 符文覆寫（Rune Override）自訂即時懸停拆解卡（ADR-0027）。
 *
 * 取代延遲且難以掃讀的瀏覽器原生 `title`，掛載於 `document.body` 並設 `pointer-events: none`，
 * 確保絕不阻擋使用者點擊官方 `.s[data-field]` 欄位觸發官方排序。
 */
import { t, type I18nKey } from '@/utils/i18n';
import type {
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

export const OVERRIDE_POPOVER_CLASS = 'poexd-override-popover';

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

function appendCostSection(
  doc: Document,
  card: HTMLElement,
  cost: CompletionCostBreakdown,
): void {
  const sec = doc.createElement('div');
  sec.className = 'poexd-override-popover-section';
  sec.appendChild(createTextEl(doc, 'div', 'poexd-override-popover-kicker', t('normalizer.hover.costSection')));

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
      const row = doc.createElement('div');
      row.className = 'poexd-override-popover-kv';
      row.append(
        createTextEl(
          doc,
          'span',
          'poexd-override-popover-k',
          `${line.count}× ${formatLocalizedPoe2ItemName(line.name)}`,
        ),
        createTextEl(doc, 'span', 'poexd-override-popover-v', priceText),
      );
      sec.appendChild(row);
    }
  }

  if (cost.listedPrimary !== undefined && cost.effectivePrimary !== undefined) {
    const totals = doc.createElement('div');
    totals.className = 'poexd-override-popover-totals';
    const listedRow = doc.createElement('div');
    listedRow.className = 'poexd-override-popover-kv';
    listedRow.append(
      createTextEl(doc, 'span', 'poexd-override-popover-k', t('normalizer.hover.listedPrice')),
      createTextEl(
        doc,
        'span',
        'poexd-override-popover-v',
        formatPrimaryCurrencyCost(cost.listedPrimary, cost.primaryCurrency),
      ),
    );
    const effRow = doc.createElement('div');
    effRow.className = 'poexd-override-popover-kv poexd-override-popover-kv--strong';
    effRow.append(
      createTextEl(doc, 'span', 'poexd-override-popover-k', t('normalizer.hover.effectiveCost')),
      createTextEl(
        doc,
        'span',
        'poexd-override-popover-v',
        formatPrimaryCurrencyCost(cost.effectivePrimary, cost.primaryCurrency),
      ),
    );
    totals.append(listedRow, effRow);
    sec.appendChild(totals);
  } else if (cost.totalPrimary > 0) {
    const compRow = doc.createElement('div');
    compRow.className = 'poexd-override-popover-kv poexd-override-popover-kv--strong';
    compRow.append(
      createTextEl(doc, 'span', 'poexd-override-popover-k', t('normalizer.hover.completionCost')),
      createTextEl(
        doc,
        'span',
        'poexd-override-popover-v',
        formatPrimaryCurrencyCost(cost.totalPrimary, cost.primaryCurrency),
      ),
    );
    sec.appendChild(compRow);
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

  // Header
  const header = doc.createElement('div');
  header.className = 'poexd-override-popover-header';
  header.append(
    createTextEl(doc, 'span', 'poexd-override-popover-title', `${fieldLabel} ${targetText} (${diffText})`),
  );
  card.appendChild(header);

  // Meta: Slot, sockets, quality, status tags
  const metaSec = doc.createElement('div');
  metaSec.className = 'poexd-override-popover-section';
  metaSec.appendChild(
    createTextEl(
      doc,
      'div',
      'poexd-override-popover-line',
      t('normalizer.tooltip.slot', {
        slot: slotDisplayName(analysis.slot),
        limit: analysis.defaultLimit,
      }),
    ),
  );
  const socketText = `${t('normalizer.tooltip.socketsCurrent', {
    current: stats.socketsCount,
    filled: stats.filledSocketsCount,
  })}${
    analysis.canAddSockets
      ? t('normalizer.tooltip.canAddSockets', { target: analysis.targetSockets })
      : ''
  }`;
  metaSec.appendChild(createTextEl(doc, 'div', 'poexd-override-popover-line', socketText));

  const qualLine =
    stats.targetQuality !== stats.baselineQuality
      ? t('normalizer.hover.quality', {
          base: stats.baselineQuality,
          target: stats.targetQuality,
        })
      : t('normalizer.hover.qualitySingle', { base: stats.baselineQuality });
  metaSec.appendChild(createTextEl(doc, 'div', 'poexd-override-popover-muted', qualLine));

  const tags = collectStatusTags(stats);
  if (tags.length > 0) {
    const tagsEl = doc.createElement('div');
    tagsEl.className = 'poexd-override-popover-tags';
    for (const tag of tags) {
      tagsEl.appendChild(createTextEl(doc, 'span', 'poexd-override-popover-tag', tag));
    }
    metaSec.appendChild(tagsEl);
  }
  card.appendChild(metaSec);

  // Plan & Locked Socket-Bound augments
  const planSec = doc.createElement('div');
  planSec.className = 'poexd-override-popover-section';
  planSec.appendChild(createTextEl(doc, 'div', 'poexd-override-popover-kicker', t('normalizer.hover.plan')));
  const planSummary =
    stats.plan.length > 0
      ? stats.plan.map((p) => `${p.count}× ${formatLocalizedPoe2ItemName(p.name)}`).join(' + ')
      : t('normalizer.hover.planNone');
  planSec.appendChild(createTextEl(doc, 'div', 'poexd-override-popover-line', planSummary));

  if (analysis.lockedSockets > 0) {
    const lockedLabel = t('normalizer.hover.lockedList', { count: analysis.lockedSockets });
    const names =
      analysis.lockedAugmentNames.length > 0
        ? `: ${analysis.lockedAugmentNames.map(formatLocalizedPoe2ItemName).join(', ')}`
        : '';
    planSec.appendChild(
      createTextEl(doc, 'div', 'poexd-override-popover-warn', `${lockedLabel}${names}`),
    );
  }
  card.appendChild(planSec);

  // Clean -> Potential stats breakdown
  const statsSec = doc.createElement('div');
  statsSec.className = 'poexd-override-popover-section';
  if (stats.type === 'weapon') {
    const w = stats as WeaponNormalizedStats;
    statsSec.appendChild(
      createTextEl(
        doc,
        'div',
        'poexd-override-popover-line',
        t('normalizer.tooltip.cleanWeapon', {
          pdps: w.clean.pdps,
          edps: w.clean.edps,
          dps: w.clean.dps,
        }),
      ),
    );
    statsSec.appendChild(
      createTextEl(
        doc,
        'div',
        'poexd-override-popover-line',
        t('normalizer.tooltip.potentialWeapon', {
          pdps: w.potential.pdps,
          edps: w.potential.edps,
          dps: w.potential.dps,
          diff: formatSigned(w.potential.diffDps),
        }),
      ),
    );
    statsSec.appendChild(
      createTextEl(
        doc,
        'div',
        'poexd-override-popover-muted',
        t('normalizer.hover.dphLine', {
          clean: w.clean.dph,
          potential: w.potential.dph,
          cleanPhys: w.clean.pdph,
          potentialPhys: w.potential.pdph,
        }),
      ),
    );
  } else if (stats.type === 'armour') {
    const a = stats as ArmourNormalizedStats;
    if (!a.isPureWard) {
      statsSec.appendChild(
        createTextEl(
          doc,
          'div',
          'poexd-override-popover-line',
          t('normalizer.tooltip.cleanArmour', {
            total: a.clean.totalDefense,
            armour: a.clean.armour,
            evasion: a.clean.evasion,
            es: a.clean.energyShield,
          }),
        ),
      );
      statsSec.appendChild(
        createTextEl(
          doc,
          'div',
          'poexd-override-popover-line',
          t('normalizer.tooltip.potentialArmour', {
            total: a.potential.totalDefense,
            diff: formatSigned(a.potential.diffTotalDefense),
          }),
        ),
      );
    }
    if (a.current.ward > 0 || a.potential.ward > 0) {
      statsSec.appendChild(
        createTextEl(
          doc,
          'div',
          'poexd-override-popover-line',
          t('normalizer.hover.wardLine', {
            clean: a.clean.ward,
            potential: a.potential.ward,
            diff: formatSigned(a.potential.diffWard),
          }),
        ),
      );
    }
    if (a.hasShieldBlock) {
      statsSec.appendChild(
        createTextEl(
          doc,
          'div',
          'poexd-override-popover-line',
          t('normalizer.hover.blockLine', {
            clean: a.clean.block,
            potential: a.potential.block,
            diff: formatSigned(a.potential.diffBlock),
          }),
        ),
      );
    }
  } else {
    const s = stats as SceptreNormalizedStats;
    statsSec.appendChild(
      createTextEl(
        doc,
        'div',
        'poexd-override-popover-line',
        t('normalizer.hover.spiritLine', {
          clean: s.clean.spirit,
          potential: s.potential.spirit,
          diff: formatSigned(s.potential.diffSpirit),
        }),
      ),
    );
  }
  card.appendChild(statsSec);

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

  const rect = typeof anchor.getBoundingClientRect === 'function' ? anchor.getBoundingClientRect() : null;
  if (rect) {
    const win = doc.defaultView;
    const vw = win?.innerWidth ?? 1280;
    const vh = win?.innerHeight ?? 800;
    const width = popover.offsetWidth || 280;
    const height = popover.offsetHeight || 180;
    const left = Math.max(8, Math.min(vw - width - 8, rect.left));
    const preferBelow = rect.bottom + 8 + height <= vh;
    const top = preferBelow ? rect.bottom + 6 : Math.max(8, rect.top - height - 6);
    popover.style.left = `${Math.round(left)}px`;
    popover.style.top = `${Math.round(top)}px`;
  }

  return popover;
}
