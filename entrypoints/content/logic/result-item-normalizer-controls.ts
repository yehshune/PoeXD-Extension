/**
 * PoE 2 符文覆寫（Rune Override）工具列控制項與排序指標投影（ADR-0027）。
 *
 * 將武器／防具／權杖單層分組下拉選單（「完美｜高階｜普通」階級切換、
 * 正交 1 孔混插勾選）、語境化隱藏判斷與排序指標萃取收斂成純投影模組。
 */
import { t } from '@/utils/i18n';
import {
  type ArmourDefenseFocus,
  type NormalizedItemStats,
  type PoE2SocketablesArtifact,
  type RuneBudgetTier,
  type RuneSubstitutionConfig,
} from '@/utils/poe2-item-normalizer';
import {
  formatArmourTargetLabel,
  formatSceptreTargetLabel,
  formatWeaponTargetLabel,
  getArmourPrimaryMetric,
} from '@/utils/poe2-normalizer/display';
import {
  getArmourRuneKey,
  getArmourRuneOptions,
  getSceptreRuneKey,
  getSceptreRuneOptions,
  getWeaponRuneKey,
  getWeaponRuneOptions,
  resolveArmourConfigByKey,
  resolveWeaponConfigByKey,
} from '@/utils/poe2-normalizer/presets';
import {
  ARMOUR_DEFENSE_FOCUS_ORDER,
  getEffectiveArmourDefenseFocus,
  isArmourDefenseFocusApplicable,
  normalizeArmourDefenseFocus,
  sumFocusedArmourDefense,
} from '@/utils/poe2-normalizer/types';
import {
  AUGMENT_IDS,
  TIER_AUGMENT_IDS,
  formatAugmentEffectText,
  getActivePoE2Socketables,
} from '@/utils/poe2-normalizer/socketables';
import type { SvgIconSpec } from '@/utils/safe-dom';
import {
  ARMOUR_BLOCK_SORT_MODES,
  ARMOUR_DEFENSE_SORT_MODES,
  ARMOUR_WARD_SORT_MODES,
  SCEPTRE_SORT_MODES,
  WEAPON_SORT_MODES,
  type SortExtraControl,
  type SortMode,
} from './result-sort-modes';

const ICON_SVG_ATTRS = {
  width: '14',
  height: '14',
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  'stroke-width': '1.75',
  'stroke-linecap': 'round',
  'stroke-linejoin': 'round',
  'aria-hidden': 'true',
} as const;

const SWORD_SVG: SvgIconSpec = {
  attrs: ICON_SVG_ATTRS,
  paths: ['M14.5 17.5 3 6V3h3l11.5 11.5', 'm13 19 6-6', 'm16 16 4 4', 'm19 21 2-2'],
};

const SHIELD_SVG: SvgIconSpec = {
  attrs: ICON_SVG_ATTRS,
  paths: ['M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z'],
};

const SCEPTRE_SVG: SvgIconSpec = {
  attrs: ICON_SVG_ATTRS,
  paths: ['m15 4 5 5-11 11-5-5L15 4Z', 'M12 7 5 14', 'M18 3l3 3', 'M3 21l3-3'],
};

export interface BatchPresence {
  total: number;
  hasWeapons: boolean;
  hasArmours: boolean;
  hasSceptres: boolean;
  hasTraditionalDefense: boolean;
  presentDefenses: ReadonlySet<ArmourDefenseFocus>;
  hasWard: boolean;
  hasShieldBlock: boolean;
}

export interface NormalizerControlsContext {
  getNormalizedMap(): Record<string, NormalizedItemStats>;
  getRuneConfig(): RuneSubstitutionConfig;
  getSocketables(): PoE2SocketablesArtifact | undefined;
  hasFetchedBatch(): boolean;
  setRuneConfig(config: Partial<RuneSubstitutionConfig>): void;
}

export function computeBatchPresence(map: Record<string, NormalizedItemStats>): BatchPresence {
  const values = Object.values(map);
  let hasWeapons = false;
  let hasArmours = false;
  let hasSceptres = false;
  let hasTraditionalDefense = false;
  const presentDefenses = new Set<ArmourDefenseFocus>();
  let hasWard = false;
  let hasShieldBlock = false;

  for (const s of values) {
    if (s.type === 'weapon') {
      hasWeapons = true;
    } else if (s.type === 'sceptre') {
      hasSceptres = true;
    } else {
      hasArmours = true;
      if (!s.isPureWard && (s.current.totalDefense > 0 || s.potential.totalDefense > 0)) {
        hasTraditionalDefense = true;
      }
      if (s.clean.armour > 0 || s.current.armour > 0) presentDefenses.add('armour');
      if (s.clean.evasion > 0 || s.current.evasion > 0) presentDefenses.add('evasion');
      if (s.clean.energyShield > 0 || s.current.energyShield > 0) presentDefenses.add('es');
      if (s.isPureWard || s.clean.ward > 0 || s.current.ward > 0) hasWard = true;
      if (s.hasShieldBlock) hasShieldBlock = true;
    }
  }

  return {
    total: values.length,
    hasWeapons,
    hasArmours,
    hasSceptres,
    hasTraditionalDefense,
    presentDefenses,
    hasWard,
    hasShieldBlock,
  };
}

export function getNormalizerHiddenSortModes(
  map: Record<string, NormalizedItemStats>,
  hasFetchedBatch: boolean,
): ReadonlySet<SortMode> {
  const presence = computeBatchPresence(map);
  const hidden = new Set<SortMode>();
  if (!hasFetchedBatch && presence.total === 0) return hidden;

  if (!presence.hasWeapons) {
    for (const m of WEAPON_SORT_MODES) hidden.add(m);
  }
  if (!presence.hasTraditionalDefense) {
    for (const m of ARMOUR_DEFENSE_SORT_MODES) hidden.add(m);
  }
  if (!presence.hasWard) {
    for (const m of ARMOUR_WARD_SORT_MODES) hidden.add(m);
  }
  if (!presence.hasShieldBlock) {
    for (const m of ARMOUR_BLOCK_SORT_MODES) hidden.add(m);
  }
  if (!presence.hasSceptres) {
    for (const m of SCEPTRE_SORT_MODES) hidden.add(m);
  }
  if (presence.total === 0) hidden.add('cp_ratio');
  return hidden;
}

export { formatArmourTargetLabel, formatSceptreTargetLabel, formatWeaponTargetLabel };

export function getNormalizerActiveTargetSummary(
  mode: SortMode,
  map: Record<string, NormalizedItemStats>,
  config: RuneSubstitutionConfig,
  socketables?: PoE2SocketablesArtifact,
): string | undefined {
  if (WEAPON_SORT_MODES.includes(mode)) return formatWeaponTargetLabel(config, socketables);
  if (
    ARMOUR_DEFENSE_SORT_MODES.includes(mode) ||
    ARMOUR_WARD_SORT_MODES.includes(mode) ||
    ARMOUR_BLOCK_SORT_MODES.includes(mode)
  ) {
    return formatArmourTargetLabel(config, socketables);
  }
  if (SCEPTRE_SORT_MODES.includes(mode)) return formatSceptreTargetLabel(config, socketables);
  if (mode === 'cp_ratio') {
    const presence = computeBatchPresence(map);
    const parts: string[] = [];
    if (presence.hasWeapons || presence.total === 0) {
      parts.push(formatWeaponTargetLabel(config, socketables));
    }
    if (presence.hasArmours) parts.push(formatArmourTargetLabel(config, socketables));
    if (presence.hasSceptres) parts.push(formatSceptreTargetLabel(config, socketables));
    return parts.join(' / ') || undefined;
  }
  return undefined;
}

export function getNormalizerSortMetric(
  stats: NormalizedItemStats | undefined,
  mode: SortMode,
  config: RuneSubstitutionConfig,
): number | undefined {
  if (!stats) return undefined;
  if (stats.type === 'weapon') {
    switch (mode) {
      case 'potential_dps':
      case 'cp_ratio':
        return stats.potential.dps;
      case 'potential_pdps':
        return stats.potential.pdps;
      case 'potential_edps':
        return stats.potential.edps;
      case 'potential_dph':
        return stats.potential.dph;
      case 'potential_pdph':
        return stats.potential.pdph;
      case 'potential_edph':
        return stats.potential.edph;
      default:
        return 0;
    }
  }
  if (stats.type === 'sceptre') {
    return mode === 'potential_spirit' || mode === 'cp_ratio' ? stats.potential.spirit : 0;
  }
  switch (mode) {
    case 'potential_def':
      return sumFocusedArmourDefense(
        stats.potential,
        getEffectiveArmourDefenseFocus(config.armourRune),
      );
    case 'cp_ratio':
      return getArmourPrimaryMetric(stats, config).value;
    case 'potential_armour':
      return stats.potential.armour;
    case 'potential_evasion':
      return stats.potential.evasion;
    case 'potential_es':
      return stats.potential.energyShield;
    case 'potential_ward':
      return stats.potential.ward;
    case 'potential_block':
      return stats.potential.block;
    default:
      return 0;
  }
}

const TIER_LABEL_KEYS: Readonly<
  Record<
    RuneBudgetTier,
    'normalizer.tier.perfect' | 'normalizer.tier.greater' | 'normalizer.tier.normal'
  >
> = {
  perfect: 'normalizer.tier.perfect',
  greater: 'normalizer.tier.greater',
  normal: 'normalizer.tier.normal',
};

function buildWeaponHelpTooltip(
  tier: RuneBudgetTier,
  socketables?: PoE2SocketablesArtifact,
): string {
  const catalog = getActivePoE2Socketables(socketables);
  const ids = TIER_AUGMENT_IDS[tier];
  const tierLabel = t(TIER_LABEL_KEYS[tier]);
  const aps = formatAugmentEffectText(catalog, AUGMENT_IDS.quipolatl, 'aps_percent');
  const chaos = formatAugmentEffectText(catalog, AUGMENT_IDS.citaqualotlChaos, 'flat_chaos');
  return t('normalizer.help.weapon', {
    tier: tierLabel,
    iron: formatAugmentEffectText(catalog, ids.iron, 'phys_percent'),
    fire: formatAugmentEffectText(catalog, ids.desert, 'flat_fire'),
    cold: formatAugmentEffectText(catalog, ids.glacial, 'flat_cold'),
    lightning: formatAugmentEffectText(catalog, ids.storm, 'flat_lightning'),
    aps,
    chaos,
  });
}

function buildArmourHelpTooltip(
  tier: RuneBudgetTier,
  socketables?: PoE2SocketablesArtifact,
): string {
  const catalog = getActivePoE2Socketables(socketables);
  const ids = TIER_AUGMENT_IDS[tier];
  const tierLabel = t(TIER_LABEL_KEYS[tier]);
  const fAr = formatAugmentEffectText(catalog, AUGMENT_IDS.foundations, 'flat_armour');
  const fEv = formatAugmentEffectText(catalog, AUGMENT_IDS.foundations, 'flat_evasion');
  const fEs = formatAugmentEffectText(catalog, AUGMENT_IDS.foundations, 'flat_es');
  const foundations = `+${fAr}/+${fEv}/+${fEs}`;
  return t('normalizer.help.armour', {
    tier: tierLabel,
    iron: formatAugmentEffectText(catalog, ids.iron, 'def_percent'),
    foundations,
    ward: formatAugmentEffectText(catalog, ids.ward, 'flat_ward'),
    wardPct: formatAugmentEffectText(catalog, AUGMENT_IDS.wardingReinforcement, 'ward_percent'),
    block: formatAugmentEffectText(catalog, AUGMENT_IDS.oxIdol, 'block_percent'),
  });
}

function buildTierSegmentState(tier: RuneBudgetTier, isNone: boolean) {
  return {
    key: 'tier',
    label: t('normalizer.tier.label'),
    activeKey: tier,
    disabled: isNone,
    options: [
      { key: 'perfect', label: t('normalizer.tier.perfect') },
      { key: 'greater', label: t('normalizer.tier.greater') },
      { key: 'normal', label: t('normalizer.tier.normal') },
    ],
  };
}

function buildTierSegment(
  tier: RuneBudgetTier,
  isNone: boolean,
  onTier: (tier: RuneBudgetTier) => void,
) {
  return {
    ...buildTierSegmentState(tier, isNone),
    variant: 'inline' as const,
    onSelect: (key: string) => {
      if (key === 'perfect' || key === 'greater' || key === 'normal') onTier(key);
    },
  };
}

function buildWeaponToggleStates(config: RuneSubstitutionConfig, isNone: boolean) {
  return [
    {
      key: 'allowApsCore',
      label: t('normalizer.toggle.allowApsCore'),
      meta: t('normalizer.toggle.allowApsCoreMeta'),
      checked: Boolean(config.weaponRune.allowApsCore),
      disabled: isNone,
    },
    {
      key: 'allowChaosCore',
      label: t('normalizer.toggle.allowChaosCore'),
      meta: t('normalizer.toggle.allowChaosCoreMeta'),
      checked: Boolean(config.weaponRune.allowChaosCore),
      disabled: isNone,
    },
  ];
}

function getVisibleArmourDefenseDims(
  presence: BatchPresence,
  activeFocus: readonly ArmourDefenseFocus[],
): ArmourDefenseFocus[] {
  if (presence.total === 0) return [...ARMOUR_DEFENSE_FOCUS_ORDER];
  return ARMOUR_DEFENSE_FOCUS_ORDER.filter(
    (dim) => presence.presentDefenses.has(dim) || activeFocus.includes(dim),
  );
}

function buildArmourDefenseFocusState(config: RuneSubstitutionConfig, presence: BatchPresence) {
  const focusApplicable = isArmourDefenseFocusApplicable(config.armourRune.type);
  const activeFocus = getEffectiveArmourDefenseFocus(config.armourRune) ?? [];
  const visibleDims = new Set(getVisibleArmourDefenseDims(presence, activeFocus));
  const hiddenOptionKeys = new Set<string>(
    ARMOUR_DEFENSE_FOCUS_ORDER.filter((dim) => !visibleDims.has(dim)),
  );
  const hidden =
    !focusApplicable ||
    (presence.total > 0 && presence.presentDefenses.size < 2 && activeFocus.length === 0);

  return {
    key: 'defenseFocus',
    label: t('normalizer.defenseFocus.label'),
    multiSelect: true as const,
    activeKeys: activeFocus,
    hidden,
    hiddenOptionKeys,
    disabled: !focusApplicable,
    options: [
      { key: 'armour', label: t('normalizer.defenseFocus.armour') },
      { key: 'evasion', label: t('normalizer.defenseFocus.evasion') },
      { key: 'es', label: t('normalizer.defenseFocus.es') },
    ],
  };
}

export function buildNormalizerLeadingControls(ctx: NormalizerControlsContext): SortExtraControl[] {
  const setWeaponTier = (tier: RuneBudgetTier): void => {
    const cfg = ctx.getRuneConfig();
    const resolved = resolveWeaponConfigByKey(getWeaponRuneKey(cfg.weaponRune), {
      tier,
      allowApsCore: Boolean(cfg.weaponRune.allowApsCore),
      allowChaosCore: Boolean(cfg.weaponRune.allowChaosCore),
      catalog: ctx.getSocketables(),
    });
    if (resolved) ctx.setRuneConfig({ weaponRune: resolved });
  };

  const setArmourTier = (tier: RuneBudgetTier): void => {
    const cfg = ctx.getRuneConfig();
    const resolved = resolveArmourConfigByKey(getArmourRuneKey(cfg.armourRune), {
      tier,
      defenseFocus: cfg.armourRune.defenseFocus,
      catalog: ctx.getSocketables(),
    });
    if (resolved) ctx.setRuneConfig({ armourRune: resolved });
  };

  const toggleArmourDefenseFocus = (dim: string): void => {
    if (dim !== 'armour' && dim !== 'evasion' && dim !== 'es') return;
    const cfg = ctx.getRuneConfig();
    if (!isArmourDefenseFocusApplicable(cfg.armourRune.type)) return;
    const presence = computeBatchPresence(ctx.getNormalizedMap());
    const prevFocus = getEffectiveArmourDefenseFocus(cfg.armourRune) ?? [];
    const visibleDims = getVisibleArmourDefenseDims(presence, prevFocus);
    const current = new Set<ArmourDefenseFocus>(prevFocus);
    if (current.has(dim)) current.delete(dim);
    else current.add(dim);
    const nextList = ARMOUR_DEFENSE_FOCUS_ORDER.filter((k) => current.has(k));
    const allVisibleSelected = visibleDims.length >= 2 && visibleDims.every((k) => current.has(k));
    const normalized =
      nextList.length === 0 || allVisibleSelected
        ? undefined
        : normalizeArmourDefenseFocus(nextList);
    ctx.setRuneConfig({
      armourRune: {
        ...cfg.armourRune,
        ...(normalized ? { defenseFocus: normalized } : { defenseFocus: undefined }),
      },
    });
  };

  return [
    {
      type: 'weapon',
      getIcon: () => SWORD_SVG,
      getTitle: () => t('normalizer.btn.weaponTitle'),
      getHeader: () => t('normalizer.btn.weaponHeader'),
      getHelpLabel: () => t('normalizer.help.label'),
      getHelpTooltip: () =>
        buildWeaponHelpTooltip(
          ctx.getRuneConfig().weaponRune.tier ?? 'perfect',
          ctx.getSocketables(),
        ),
      getToggleGroupLabel: () => t('normalizer.toggle.groupLabel'),
      getOptions: () => {
        const cfg = ctx.getRuneConfig();
        const tier = cfg.weaponRune.tier ?? 'perfect';
        return getWeaponRuneOptions(ctx.getSocketables(), tier).map((opt) => ({
          key: opt.key,
          label: opt.label,
          meta: opt.meta,
          group: opt.group,
          groupLabel: opt.groupLabel,
          onSelect: () => {
            const latest = ctx.getRuneConfig();
            const resolved = resolveWeaponConfigByKey(opt.key, {
              tier: latest.weaponRune.tier ?? 'perfect',
              allowApsCore: Boolean(latest.weaponRune.allowApsCore),
              allowChaosCore: Boolean(latest.weaponRune.allowChaosCore),
              catalog: ctx.getSocketables(),
            });
            if (!resolved) return;
            ctx.setRuneConfig({ weaponRune: resolved });
          },
        }));
      },
      getSegments: () => {
        const cfg = ctx.getRuneConfig();
        return [
          buildTierSegment(
            cfg.weaponRune.tier ?? 'perfect',
            cfg.weaponRune.type === 'none',
            setWeaponTier,
          ),
        ];
      },
      getToggles: () => {
        const cfg = ctx.getRuneConfig();
        const states = buildWeaponToggleStates(cfg, cfg.weaponRune.type === 'none');
        return [
          {
            ...states[0],
            onToggle: (checked: boolean) =>
              ctx.setRuneConfig({
                weaponRune: { ...ctx.getRuneConfig().weaponRune, allowApsCore: checked },
              }),
          },
          {
            ...states[1],
            onToggle: (checked: boolean) =>
              ctx.setRuneConfig({
                weaponRune: { ...ctx.getRuneConfig().weaponRune, allowChaosCore: checked },
              }),
          },
        ];
      },
      getState: () => {
        const cfg = ctx.getRuneConfig();
        const presence = computeBatchPresence(ctx.getNormalizedMap());
        const tier = cfg.weaponRune.tier ?? 'perfect';
        const currentKey = getWeaponRuneKey(cfg.weaponRune);
        const options = getWeaponRuneOptions(ctx.getSocketables(), tier);
        const currentOpt = options.find((o) => o.key === currentKey) ?? options[0];
        const labelWithMeta = currentOpt.meta
          ? `${currentOpt.label} (${currentOpt.meta})`
          : currentOpt.label;
        const isNone = currentKey === 'none';
        return {
          currentKey,
          titleText: t('normalizer.activeWeaponRune', { label: labelWithMeta }),
          headerText: t('normalizer.btn.weaponHeader'),
          helpLabel: t('normalizer.help.label'),
          helpTooltip: buildWeaponHelpTooltip(tier, ctx.getSocketables()),
          buttonLabel: formatWeaponTargetLabel(cfg, ctx.getSocketables()),
          isActive: false,
          isMuted: isNone,
          hidden: (ctx.hasFetchedBatch() || presence.total > 0) && !presence.hasWeapons,
          segments: [buildTierSegmentState(tier, isNone)],
          toggles: buildWeaponToggleStates(cfg, isNone),
        };
      },
    },
    {
      type: 'armour',
      getIcon: () => SHIELD_SVG,
      getTitle: () => t('normalizer.btn.armourTitle'),
      getHeader: () => t('normalizer.btn.armourHeader'),
      getHelpLabel: () => t('normalizer.help.label'),
      getHelpTooltip: () =>
        buildArmourHelpTooltip(
          ctx.getRuneConfig().armourRune.tier ?? 'perfect',
          ctx.getSocketables(),
        ),
      getOptions: () => {
        const cfg = ctx.getRuneConfig();
        const tier = cfg.armourRune.tier ?? 'perfect';
        return getArmourRuneOptions(ctx.getSocketables(), tier).map((opt) => ({
          key: opt.key,
          label: opt.label,
          meta: opt.meta,
          group: opt.group,
          groupLabel: opt.groupLabel,
          onSelect: () => {
            const latest = ctx.getRuneConfig();
            const resolved = resolveArmourConfigByKey(opt.key, {
              tier: latest.armourRune.tier ?? 'perfect',
              defenseFocus: latest.armourRune.defenseFocus,
              catalog: ctx.getSocketables(),
            });
            if (!resolved) return;
            ctx.setRuneConfig({ armourRune: resolved });
          },
        }));
      },
      getSegments: () => {
        const cfg = ctx.getRuneConfig();
        const presence = computeBatchPresence(ctx.getNormalizedMap());
        return [
          buildTierSegment(
            cfg.armourRune.tier ?? 'perfect',
            cfg.armourRune.type === 'none',
            setArmourTier,
          ),
          {
            ...buildArmourDefenseFocusState(cfg, presence),
            variant: 'inline' as const,
            onSelect: toggleArmourDefenseFocus,
          },
        ];
      },
      getState: () => {
        const cfg = ctx.getRuneConfig();
        const presence = computeBatchPresence(ctx.getNormalizedMap());
        const tier = cfg.armourRune.tier ?? 'perfect';
        const currentKey = getArmourRuneKey(cfg.armourRune);
        const options = getArmourRuneOptions(ctx.getSocketables(), tier);
        const currentOpt = options.find((o) => o.key === currentKey) ?? options[0];
        const labelWithMeta = currentOpt.meta
          ? `${currentOpt.label} (${currentOpt.meta})`
          : currentOpt.label;
        const hiddenKeys = new Set<string>();
        if (presence.total > 0 && !presence.hasShieldBlock && currentKey !== 'block_15') {
          hiddenKeys.add('block_15');
        }
        if (presence.total > 0 && !presence.hasWard) {
          if (currentKey !== 'auto_ward') hiddenKeys.add('auto_ward');
          if (currentKey !== 'ward_flat') hiddenKeys.add('ward_flat');
          if (currentKey !== 'ward_pct') hiddenKeys.add('ward_pct');
        }
        const isNone = currentKey === 'none';
        return {
          currentKey,
          titleText: t('normalizer.activeArmourRune', { label: labelWithMeta }),
          headerText: t('normalizer.btn.armourHeader'),
          helpLabel: t('normalizer.help.label'),
          helpTooltip: buildArmourHelpTooltip(tier, ctx.getSocketables()),
          buttonLabel: formatArmourTargetLabel(cfg, ctx.getSocketables()),
          isActive: false,
          isMuted: isNone,
          hidden: (ctx.hasFetchedBatch() || presence.total > 0) && !presence.hasArmours,
          hiddenKeys,
          segments: [
            buildTierSegmentState(tier, isNone),
            buildArmourDefenseFocusState(cfg, presence),
          ],
        };
      },
    },
    {
      type: 'sceptre',
      getIcon: () => SCEPTRE_SVG,
      getTitle: () => t('normalizer.btn.sceptreTitle'),
      getHeader: () => t('normalizer.btn.sceptreHeader'),
      getOptions: () =>
        getSceptreRuneOptions(ctx.getSocketables()).map((opt) => ({
          key: opt.key,
          label: opt.label,
          meta: opt.meta,
          group: opt.group,
          onSelect: () => ctx.setRuneConfig({ sceptreRune: opt.config }),
        })),
      getState: () => {
        const cfg = ctx.getRuneConfig();
        const presence = computeBatchPresence(ctx.getNormalizedMap());
        const currentKey = getSceptreRuneKey(cfg.sceptreRune);
        const options = getSceptreRuneOptions(ctx.getSocketables());
        const currentOpt = options.find((o) => o.key === currentKey) ?? options[0];
        const labelWithMeta = currentOpt.meta
          ? `${currentOpt.label} (${currentOpt.meta})`
          : currentOpt.label;
        return {
          currentKey,
          titleText: t('normalizer.activeSceptreRune', { label: labelWithMeta }),
          headerText: t('normalizer.btn.sceptreHeader'),
          buttonLabel: currentOpt.shortLabel,
          isActive: false,
          isMuted: currentKey === 'none',
          hidden: !presence.hasSceptres,
        };
      },
    },
  ];
}
