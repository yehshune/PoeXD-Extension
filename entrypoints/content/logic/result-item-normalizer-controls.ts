/**
 * PoE 2 符文覆寫（Rune Override）工具列控制項與排序指標投影（ADR-0027）。
 *
 * 將武器／防具／權杖下拉選單（「自動推導 ｜ 手動插滿」分頁、「完美 ｜ 高階」階級切換、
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
  getArmourTabForConfig,
  getSceptreRuneKey,
  getSceptreRuneOptions,
  getWeaponRuneKey,
  getWeaponRuneOptions,
  getWeaponTabForConfig,
  resolveArmourConfigByKey,
  resolveWeaponConfigByKey,
  type RuneTabMode,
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
  getWeaponTab(): RuneTabMode;
  setWeaponTab(tab: RuneTabMode): void;
  getArmourTab(): RuneTabMode;
  setArmourTab(tab: RuneTabMode): void;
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
  armourTab: RuneTabMode,
  socketables?: PoE2SocketablesArtifact,
): string | undefined {
  if (WEAPON_SORT_MODES.includes(mode)) return formatWeaponTargetLabel(config, socketables);
  if (
    ARMOUR_DEFENSE_SORT_MODES.includes(mode) ||
    ARMOUR_WARD_SORT_MODES.includes(mode) ||
    ARMOUR_BLOCK_SORT_MODES.includes(mode)
  ) {
    return formatArmourTargetLabel(config, armourTab, socketables);
  }
  if (SCEPTRE_SORT_MODES.includes(mode)) return formatSceptreTargetLabel(config, socketables);
  if (mode === 'cp_ratio') {
    const presence = computeBatchPresence(map);
    const parts: string[] = [];
    if (presence.hasWeapons || presence.total === 0) {
      parts.push(formatWeaponTargetLabel(config, socketables));
    }
    if (presence.hasArmours) parts.push(formatArmourTargetLabel(config, armourTab, socketables));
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
  tab: RuneTabMode,
  socketables?: PoE2SocketablesArtifact,
): string {
  const catalog = getActivePoE2Socketables(socketables);
  const ids = TIER_AUGMENT_IDS[tier];
  const tierLabel = t(TIER_LABEL_KEYS[tier]);
  const aps = formatAugmentEffectText(catalog, AUGMENT_IDS.quipolatl, 'aps_percent');
  const chaos = formatAugmentEffectText(catalog, AUGMENT_IDS.citaqualotlChaos, 'flat_chaos');
  const autoText = t('normalizer.help.weaponAuto', {
    tier: tierLabel,
    iron: formatAugmentEffectText(catalog, ids.iron, 'phys_percent'),
    tempered: formatAugmentEffectText(catalog, ids.tempered, 'flat_phys'),
    fire: formatAugmentEffectText(catalog, ids.desert, 'flat_fire'),
    cold: formatAugmentEffectText(catalog, ids.glacial, 'flat_cold'),
    lightning: formatAugmentEffectText(catalog, ids.storm, 'flat_lightning'),
    aps,
    chaos,
  });
  if (tab !== 'manual') return autoText;
  const manualText = t('normalizer.help.weaponManual', { tier: tierLabel, aps, chaos });
  return `${manualText}\n\n${autoText}`;
}

function buildArmourHelpTooltip(
  tier: RuneBudgetTier,
  tab: RuneTabMode,
  socketables?: PoE2SocketablesArtifact,
): string {
  const catalog = getActivePoE2Socketables(socketables);
  const ids = TIER_AUGMENT_IDS[tier];
  const tierLabel = t(TIER_LABEL_KEYS[tier]);
  const fAr = formatAugmentEffectText(catalog, AUGMENT_IDS.foundations, 'flat_armour');
  const fEv = formatAugmentEffectText(catalog, AUGMENT_IDS.foundations, 'flat_evasion');
  const fEs = formatAugmentEffectText(catalog, AUGMENT_IDS.foundations, 'flat_es');
  const foundations = `+${fAr}/+${fEv}/+${fEs}`;
  const autoText = t('normalizer.help.armourAuto', {
    tier: tierLabel,
    iron: formatAugmentEffectText(catalog, ids.iron, 'def_percent'),
    foundations,
    ward: formatAugmentEffectText(catalog, ids.ward, 'flat_ward'),
    wardPct: formatAugmentEffectText(catalog, AUGMENT_IDS.wardingReinforcement, 'ward_percent'),
    block: formatAugmentEffectText(catalog, AUGMENT_IDS.oxIdol, 'block_percent'),
  });
  if (tab !== 'manual') return autoText;
  const manualText = t('normalizer.help.armourManual', { tier: tierLabel, foundations });
  return `${manualText}\n\n${autoText}`;
}

function buildModeTierStates(
  tab: RuneTabMode,
  tier: RuneBudgetTier,
  isNone: boolean,
  activeOwnerTab?: RuneTabMode,
) {
  return [
    {
      key: 'mode',
      activeKey: tab,
      indicatorKey: isNone ? undefined : activeOwnerTab,
      options: [
        { key: 'auto', label: t('normalizer.mode.auto') },
        { key: 'manual', label: t('normalizer.mode.manual') },
      ],
    },
    {
      key: 'tier',
      label: t('normalizer.tier.label'),
      activeKey: tier,
      disabled: isNone,
      options: [
        { key: 'perfect', label: t('normalizer.tier.perfect') },
        { key: 'greater', label: t('normalizer.tier.greater') },
        { key: 'normal', label: t('normalizer.tier.normal') },
      ],
    },
  ];
}

function buildModeTierSegments(
  tab: RuneTabMode,
  tier: RuneBudgetTier,
  isNone: boolean,
  activeOwnerTab: RuneTabMode | undefined,
  onTab: (tab: RuneTabMode) => void,
  onTier: (tier: RuneBudgetTier) => void,
) {
  const states = buildModeTierStates(tab, tier, isNone, activeOwnerTab);
  return [
    {
      ...states[0],
      variant: 'tabs' as const,
      onSelect: (key: string) => {
        if (key === 'auto' || key === 'manual') onTab(key);
      },
    },
    {
      ...states[1],
      variant: 'inline' as const,
      onSelect: (key: string) => {
        if (key === 'perfect' || key === 'greater' || key === 'normal') onTier(key);
      },
    },
  ];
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
      disabled: isNone || config.weaponRune.type === 'auto_phys',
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
    const resolved = resolveArmourConfigByKey(
      getArmourRuneKey(cfg.armourRune, ctx.getArmourTab()),
      { tier, defenseFocus: cfg.armourRune.defenseFocus, catalog: ctx.getSocketables() },
    );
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
          ctx.getWeaponTab(),
          ctx.getSocketables(),
        ),
      getToggleGroupLabel: () => t('normalizer.toggle.groupLabel'),
      onOpen: () => {
        const cfg = ctx.getRuneConfig();
        if (cfg.weaponRune.type === 'none') return;
        const ownerTab = getWeaponTabForConfig(cfg.weaponRune);
        if (ownerTab !== ctx.getWeaponTab()) ctx.setWeaponTab(ownerTab);
      },
      getOptions: () => {
        const cfg = ctx.getRuneConfig();
        const tier = cfg.weaponRune.tier ?? 'perfect';
        return getWeaponRuneOptions(ctx.getSocketables(), tier).map((opt) => ({
          key: opt.key,
          label: opt.label,
          meta: opt.meta,
          group: opt.group,
          onSelect: () => {
            const latest = ctx.getRuneConfig();
            const resolved = resolveWeaponConfigByKey(opt.key, {
              tier: latest.weaponRune.tier ?? 'perfect',
              allowApsCore: Boolean(latest.weaponRune.allowApsCore),
              allowChaosCore: Boolean(latest.weaponRune.allowChaosCore),
              catalog: ctx.getSocketables(),
            });
            if (!resolved) return;
            if (opt.mode === 'auto' || opt.mode === 'manual') ctx.setWeaponTab(opt.mode);
            ctx.setRuneConfig({ weaponRune: resolved });
          },
        }));
      },
      getSegments: () => {
        const cfg = ctx.getRuneConfig();
        return buildModeTierSegments(
          ctx.getWeaponTab(),
          cfg.weaponRune.tier ?? 'perfect',
          cfg.weaponRune.type === 'none',
          getWeaponTabForConfig(cfg.weaponRune),
          (tab) => ctx.setWeaponTab(tab),
          setWeaponTier,
        );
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
        const tab = ctx.getWeaponTab();
        const hiddenKeys = new Set<string>();
        for (const opt of options) {
          if (opt.mode !== 'none' && opt.mode !== tab) hiddenKeys.add(opt.key);
        }
        const isNone = currentKey === 'none';
        return {
          currentKey,
          titleText: t('normalizer.activeWeaponRune', { label: labelWithMeta }),
          headerText: t('normalizer.btn.weaponHeader'),
          helpLabel: t('normalizer.help.label'),
          helpTooltip: buildWeaponHelpTooltip(tier, tab, ctx.getSocketables()),
          buttonLabel: formatWeaponTargetLabel(cfg, ctx.getSocketables()),
          isActive: false,
          isMuted: isNone,
          hidden: (ctx.hasFetchedBatch() || presence.total > 0) && !presence.hasWeapons,
          hiddenKeys,
          segments: buildModeTierStates(tab, tier, isNone, getWeaponTabForConfig(cfg.weaponRune)),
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
          ctx.getArmourTab(),
          ctx.getSocketables(),
        ),
      onOpen: () => {
        const cfg = ctx.getRuneConfig();
        if (cfg.armourRune.type === 'none') return;
        const ownerTab = getArmourTabForConfig(cfg.armourRune);
        if (ownerTab !== ctx.getArmourTab()) ctx.setArmourTab(ownerTab);
      },
      getOptions: () => {
        const cfg = ctx.getRuneConfig();
        const tier = cfg.armourRune.tier ?? 'perfect';
        return getArmourRuneOptions(ctx.getSocketables(), tier).map((opt) => ({
          key: opt.key,
          label: opt.label,
          meta: opt.meta,
          group: opt.group,
          onSelect: () => {
            const latest = ctx.getRuneConfig();
            const resolved = resolveArmourConfigByKey(opt.key, {
              tier: latest.armourRune.tier ?? 'perfect',
              defenseFocus: latest.armourRune.defenseFocus,
              catalog: ctx.getSocketables(),
            });
            if (!resolved) return;
            if (opt.mode === 'auto' || opt.mode === 'manual') ctx.setArmourTab(opt.mode);
            ctx.setRuneConfig({ armourRune: resolved });
          },
        }));
      },
      getSegments: () => {
        const cfg = ctx.getRuneConfig();
        const presence = computeBatchPresence(ctx.getNormalizedMap());
        return [
          ...buildModeTierSegments(
            ctx.getArmourTab(),
            cfg.armourRune.tier ?? 'perfect',
            cfg.armourRune.type === 'none',
            getArmourTabForConfig(cfg.armourRune),
            (tab) => ctx.setArmourTab(tab),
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
        const tab = ctx.getArmourTab();
        const currentKey = getArmourRuneKey(cfg.armourRune, tab);
        const options = getArmourRuneOptions(ctx.getSocketables(), tier);
        const currentOpt = options.find((o) => o.key === currentKey) ?? options[0];
        const labelWithMeta = currentOpt.meta
          ? `${currentOpt.label} (${currentOpt.meta})`
          : currentOpt.label;
        const hiddenKeys = new Set<string>();
        for (const opt of options) {
          if (opt.mode !== 'none' && opt.mode !== tab) hiddenKeys.add(opt.key);
        }
        if (presence.total > 0 && !presence.hasShieldBlock) {
          if (currentKey !== 'auto_block') hiddenKeys.add('auto_block');
          if (currentKey !== 'block_15') hiddenKeys.add('block_15');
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
          helpTooltip: buildArmourHelpTooltip(tier, tab, ctx.getSocketables()),
          buttonLabel: formatArmourTargetLabel(cfg, tab, ctx.getSocketables()),
          isActive: false,
          isMuted: isNone,
          hidden: (ctx.hasFetchedBatch() || presence.total > 0) && !presence.hasArmours,
          hiddenKeys,
          segments: [
            ...buildModeTierStates(tab, tier, isNone, getArmourTabForConfig(cfg.armourRune)),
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
