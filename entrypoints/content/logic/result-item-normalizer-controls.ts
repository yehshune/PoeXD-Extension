/**
 * PoE 2 符文覆寫（Rune Override）工具列控制項與排序指標投影（ADR-0027）。
 *
 * 將武器／防具／權杖單層分組下拉選單（「完美｜高階｜普通」階級切換、
 * 正交 1 孔混插勾選）與語境化隱藏判斷收斂成純投影模組；指標與存在性一律來自封裝模組的批次試算。
 */
import { t } from '@/utils/i18n';
import {
  ARMOUR_DEFENSE_FOCUS_ORDER,
  formatActiveRuneTargets,
  formatArmourRuneHelpText,
  formatArmourTargetLabel,
  formatSceptreTargetLabel,
  formatWeaponRuneHelpText,
  formatWeaponTargetLabel,
  getArmourRuneKey,
  getArmourRuneOptions,
  getEffectiveArmourDefenseFocus,
  getSceptreRuneKey,
  getSceptreRuneOptions,
  getWeaponRuneKey,
  getWeaponRuneOptions,
  isArmourDefenseFocusApplicable,
  normalizeArmourDefenseFocus,
  resolveArmourConfigByKey,
  resolveWeaponConfigByKey,
  type ArmourDefenseFocus,
  type PoE2SocketablesArtifact,
  type RuneBudgetTier,
  type RuneOverridePresence,
  type RuneOverrideSelection,
} from '@/utils/poe2-item-normalizer';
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

export interface NormalizerControlsContext {
  getPresence(): RuneOverridePresence;
  getRuneConfig(): RuneOverrideSelection;
  getSocketables(): PoE2SocketablesArtifact | undefined;
  hasFetchedBatch(): boolean;
  setRuneConfig(config: Partial<RuneOverrideSelection>): void;
}

export function getNormalizerHiddenSortModes(
  presence: RuneOverridePresence,
  hasFetchedBatch: boolean,
): ReadonlySet<SortMode> {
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

export function getNormalizerActiveTargetSummary(
  mode: SortMode,
  presence: RuneOverridePresence,
  config: RuneOverrideSelection,
): string | undefined {
  if (WEAPON_SORT_MODES.includes(mode)) return formatWeaponTargetLabel(config);
  if (
    ARMOUR_DEFENSE_SORT_MODES.includes(mode) ||
    ARMOUR_WARD_SORT_MODES.includes(mode) ||
    ARMOUR_BLOCK_SORT_MODES.includes(mode)
  ) {
    return formatArmourTargetLabel(config);
  }
  if (SCEPTRE_SORT_MODES.includes(mode)) return formatSceptreTargetLabel(config);
  if (mode === 'cp_ratio') {
    return (
      formatActiveRuneTargets(config, {
        ...presence,
        hasWeapons: presence.hasWeapons || presence.total === 0,
      }) || undefined
    );
  }
  return undefined;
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
    onSelect: (key: string) => {
      if (key === 'perfect' || key === 'greater' || key === 'normal') onTier(key);
    },
  };
}

function buildWeaponToggleStates(config: RuneOverrideSelection, isNone: boolean) {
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
  presence: RuneOverridePresence,
  activeFocus: readonly ArmourDefenseFocus[],
): ArmourDefenseFocus[] {
  if (presence.total === 0) return [...ARMOUR_DEFENSE_FOCUS_ORDER];
  return ARMOUR_DEFENSE_FOCUS_ORDER.filter(
    (dim) => presence.presentDefenses.has(dim) || activeFocus.includes(dim),
  );
}

function buildArmourDefenseFocusState(
  config: RuneOverrideSelection,
  presence: RuneOverridePresence,
) {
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
    });
    if (resolved) ctx.setRuneConfig({ weaponRune: resolved });
  };

  const setArmourTier = (tier: RuneBudgetTier): void => {
    const cfg = ctx.getRuneConfig();
    const resolved = resolveArmourConfigByKey(getArmourRuneKey(cfg.armourRune), {
      tier,
      defenseFocus: cfg.armourRune.defenseFocus,
    });
    if (resolved) ctx.setRuneConfig({ armourRune: resolved });
  };

  const toggleArmourDefenseFocus = (dim: string): void => {
    if (dim !== 'armour' && dim !== 'evasion' && dim !== 'es') return;
    const cfg = ctx.getRuneConfig();
    if (!isArmourDefenseFocusApplicable(cfg.armourRune.type)) return;
    const presence = ctx.getPresence();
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
        formatWeaponRuneHelpText(
          ctx.getRuneConfig().weaponRune.tier ?? 'perfect',
          ctx.getSocketables(),
        ),
      getToggleGroupLabel: () => t('normalizer.toggle.groupLabel'),
      getOptions: () => {
        const cfg = ctx.getRuneConfig();
        const tier = cfg.weaponRune.tier ?? 'perfect';
        return getWeaponRuneOptions(tier).map((opt) => ({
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
        const presence = ctx.getPresence();
        const tier = cfg.weaponRune.tier ?? 'perfect';
        const currentKey = getWeaponRuneKey(cfg.weaponRune);
        const options = getWeaponRuneOptions(tier);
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
          helpTooltip: formatWeaponRuneHelpText(tier, ctx.getSocketables()),
          buttonLabel: formatWeaponTargetLabel(cfg),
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
        formatArmourRuneHelpText(
          ctx.getRuneConfig().armourRune.tier ?? 'perfect',
          ctx.getSocketables(),
        ),
      getOptions: () => {
        const cfg = ctx.getRuneConfig();
        const tier = cfg.armourRune.tier ?? 'perfect';
        return getArmourRuneOptions(tier).map((opt) => ({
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
            });
            if (!resolved) return;
            ctx.setRuneConfig({ armourRune: resolved });
          },
        }));
      },
      getSegments: () => {
        const cfg = ctx.getRuneConfig();
        const presence = ctx.getPresence();
        return [
          buildTierSegment(
            cfg.armourRune.tier ?? 'perfect',
            cfg.armourRune.type === 'none',
            setArmourTier,
          ),
          {
            ...buildArmourDefenseFocusState(cfg, presence),
            onSelect: toggleArmourDefenseFocus,
          },
        ];
      },
      getState: () => {
        const cfg = ctx.getRuneConfig();
        const presence = ctx.getPresence();
        const tier = cfg.armourRune.tier ?? 'perfect';
        const currentKey = getArmourRuneKey(cfg.armourRune);
        const options = getArmourRuneOptions(tier);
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
          helpTooltip: formatArmourRuneHelpText(tier, ctx.getSocketables()),
          buttonLabel: formatArmourTargetLabel(cfg),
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
        getSceptreRuneOptions().map((opt) => ({
          key: opt.key,
          label: opt.label,
          meta: opt.meta,
          group: opt.group,
          onSelect: () => ctx.setRuneConfig({ sceptreRune: opt.config }),
        })),
      getState: () => {
        const cfg = ctx.getRuneConfig();
        const presence = ctx.getPresence();
        const currentKey = getSceptreRuneKey(cfg.sceptreRune);
        const options = getSceptreRuneOptions();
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
