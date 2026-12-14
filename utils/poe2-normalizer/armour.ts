/**
 * PoE 2 1.0 防具（護甲／閃避／能量護盾／符文保護）、盾牌格擋與權杖精魂符文覆寫試算（ADR-0027）。
 */
import { computeCompletionCost } from './completion-cost';
import {
  collectSocketedArmourMods,
  collectSocketedSceptreMods,
  extractAugmentEffectBreakdown,
  extractBlockProperty,
  extractFlatBlock,
  extractFlatDefMap,
  extractFlatWard,
  extractIncBlockPercent,
  extractIncDefPercentMap,
  extractIncSpiritPercent,
  extractIncWardPercent,
  extractPropertyValue,
  extractQualityPercent,
  extractSpiritProperty,
  extractWardProperty,
  getAugmentMultiplier,
  type DefenceBreakdown,
} from './mod-extractors';
import {
  collectEquipmentMods,
  getSocketedAugments,
  isShieldOrBuckler,
  isSocketBoundAugment,
  resolveTargetQuality,
} from './slot-and-sockets';
import {
  AUGMENT_IDS,
  TIER_AUGMENT_IDS,
  findAugmentById,
  getActivePoE2Socketables,
  getAugmentEffect,
  getAugmentScalarValue,
  getEffectScalarValue,
  inferAugmentTypeFromItem,
  isAugmentAllowedOnItem,
} from './socketables';
import {
  ARMOUR_DEFENSE_FIELD,
  ARMOUR_DEFENSE_FOCUS_ORDER,
  DEFAULT_SCEPTRE_RUNE_CONFIG,
  getEffectiveArmourDefenseFocus,
  sumFocusedArmourDefense,
  type ArmourNormalizedStats,
  type AugmentPlanItem,
  type NormalizePoe2Options,
  type RawPoeItem,
  type RuneSubstitutionConfig,
  type SceptreNormalizedStats,
  type SocketAnalysis,
} from './types';

function scaleStatWithFlatAndQuality(params: {
  currentVal: number;
  explicitInc: number;
  currentRuneInc: number;
  currentRuneFlat: number;
  targetRuneInc: number;
  targetRuneFlat: number;
  baseQuality: number;
  targetQuality: number;
}): number {
  const {
    currentVal,
    explicitInc,
    currentRuneInc,
    currentRuneFlat,
    targetRuneInc,
    targetRuneFlat,
    baseQuality,
    targetQuality,
  } = params;

  const totalScale = 1 + (explicitInc + currentRuneInc) / 100;
  const targetScale = 1 + (explicitInc + targetRuneInc) / 100;
  const baseQualScale = 1 + baseQuality / 100;
  const targetQualScale = 1 + targetQuality / 100;

  if (currentRuneFlat === 0 && targetRuneFlat === 0) {
    if (currentVal <= 0 || totalScale <= 0 || baseQualScale <= 0) return 0;
    return Math.round(
      ((currentVal * targetScale) / totalScale) * (targetQualScale / baseQualScale),
    );
  }

  const currentBase =
    currentVal > 0 && totalScale > 0 && baseQualScale > 0
      ? currentVal / (totalScale * baseQualScale)
      : 0;
  const cleanBase = Math.max(0, currentBase - currentRuneFlat);
  const nextBase = cleanBase + targetRuneFlat;
  if (nextBase <= 0) return 0;
  return Math.round(nextBase * targetScale * targetQualScale);
}

function resolveBaselineProp(
  rawPropVal: number,
  extendedVal: number | undefined,
  currentQuality: number,
  extendedBaselineQuality: number,
): { value: number; baselineQuality: number } {
  if (typeof extendedVal === 'number' && extendedVal > 0) {
    return { value: extendedVal, baselineQuality: extendedBaselineQuality };
  }
  return { value: rawPropVal, baselineQuality: currentQuality };
}

interface ArmourEval {
  armour: number;
  evasion: number;
  energyShield: number;
  totalDefense: number;
  ward: number;
  block: number;
  plan: AugmentPlanItem[];
}

export function normalizeArmour(
  raw: RawPoeItem,
  socketAnalysis: SocketAnalysis,
  config: RuneSubstitutionConfig,
  options?: NormalizePoe2Options,
): ArmourNormalizedStats {
  const catalog = getActivePoE2Socketables(options?.socketables);
  const currentQuality = extractQualityPercent(raw.properties);
  const isCraftingLocked = socketAnalysis.isCraftingLocked;
  const extendedBaselineQuality = isCraftingLocked ? currentQuality : Math.max(20, currentQuality);
  const { targetQuality } = resolveTargetQuality(raw, currentQuality);

  const rawAr = Math.round(extractPropertyValue(raw.properties, 16, ['Armour', '護甲', '护甲']));
  const rawEv = Math.round(extractPropertyValue(raw.properties, 17, ['Evasion', '閃避', '闪避']));
  const rawEs = Math.round(
    extractPropertyValue(raw.properties, 18, ['Energy Shield', '能量護盾', '能量护盾']),
  );
  const rawWard = extractWardProperty(raw.properties);
  const rawBlock = extractBlockProperty(raw.properties);

  const arBase = resolveBaselineProp(
    rawAr,
    raw.extended?.ar,
    currentQuality,
    extendedBaselineQuality,
  );
  const evBase = resolveBaselineProp(
    rawEv,
    raw.extended?.ev,
    currentQuality,
    extendedBaselineQuality,
  );
  const esBase = resolveBaselineProp(
    rawEs,
    raw.extended?.es,
    currentQuality,
    extendedBaselineQuality,
  );
  const wardBase = resolveBaselineProp(
    rawWard,
    raw.extended?.ward,
    currentQuality,
    extendedBaselineQuality,
  );

  // 用於呈現「當前（基準品質）」的值：若有 extended 則直接用，否則按目標品質（20% 起跳）換算
  const displayQual = isCraftingLocked ? currentQuality : Math.max(20, currentQuality);
  const currentArmour = scaleStatWithFlatAndQuality({
    currentVal: arBase.value,
    explicitInc: 0,
    currentRuneInc: 0,
    currentRuneFlat: 0,
    targetRuneInc: 0,
    targetRuneFlat: 0,
    baseQuality: arBase.baselineQuality,
    targetQuality: displayQual,
  });
  const currentEvasion = scaleStatWithFlatAndQuality({
    currentVal: evBase.value,
    explicitInc: 0,
    currentRuneInc: 0,
    currentRuneFlat: 0,
    targetRuneInc: 0,
    targetRuneFlat: 0,
    baseQuality: evBase.baselineQuality,
    targetQuality: displayQual,
  });
  const currentEnergyShield = scaleStatWithFlatAndQuality({
    currentVal: esBase.value,
    explicitInc: 0,
    currentRuneInc: 0,
    currentRuneFlat: 0,
    targetRuneInc: 0,
    targetRuneFlat: 0,
    baseQuality: esBase.baselineQuality,
    targetQuality: displayQual,
  });
  const currentWard = scaleStatWithFlatAndQuality({
    currentVal: wardBase.value,
    explicitInc: 0,
    currentRuneInc: 0,
    currentRuneFlat: 0,
    targetRuneInc: 0,
    targetRuneFlat: 0,
    baseQuality: wardBase.baselineQuality,
    targetQuality: displayQual,
  });
  const currentTotal = currentArmour + currentEvasion + currentEnergyShield;
  const currentBlock = Math.round(rawBlock);

  const equipmentMods = collectEquipmentMods(raw);
  const explicitIncDef = extractIncDefPercentMap(equipmentMods);
  const explicitIncWard = extractIncWardPercent(equipmentMods);
  const explicitIncBlock = extractIncBlockPercent(equipmentMods);
  const augmentEffects = extractAugmentEffectBreakdown(equipmentMods);

  const runeIncDef = extractIncDefPercentMap(raw.runeMods);
  const runeFlatDef = extractFlatDefMap(raw.runeMods);
  const runeFlatWard = extractFlatWard(raw.runeMods);
  const runeIncWard = extractIncWardPercent(raw.runeMods);
  const runeIncBlock = extractIncBlockPercent(raw.runeMods);
  const runeFlatBlock = extractFlatBlock(raw.runeMods);

  // 插槽綁定增幅固有貢獻
  const lockedAugments = getSocketedAugments(raw).filter((aug) =>
    isSocketBoundAugment(aug, catalog),
  );
  const lockedIncDefRaw: DefenceBreakdown = { armour: 0, evasion: 0, energyShield: 0 };
  const lockedFlatDefRaw: DefenceBreakdown = { armour: 0, evasion: 0, energyShield: 0 };
  let lockedFlatWardRaw = 0;
  let lockedIncWardRaw = 0;
  let lockedIncBlockRaw = 0;
  let lockedFlatBlockRaw = 0;

  for (const aug of lockedAugments) {
    const augType = inferAugmentTypeFromItem(aug, catalog);
    const mult = getAugmentMultiplier(augmentEffects, augType);
    const augMods = collectSocketedArmourMods([aug]);
    const incDef = extractIncDefPercentMap(augMods);
    const flatDef = extractFlatDefMap(augMods);
    lockedIncDefRaw.armour += Math.round(incDef.armour * mult);
    lockedIncDefRaw.evasion += Math.round(incDef.evasion * mult);
    lockedIncDefRaw.energyShield += Math.round(incDef.energyShield * mult);
    lockedFlatDefRaw.armour += Math.round(flatDef.armour * mult);
    lockedFlatDefRaw.evasion += Math.round(flatDef.evasion * mult);
    lockedFlatDefRaw.energyShield += Math.round(flatDef.energyShield * mult);
    lockedFlatWardRaw += Math.round(extractFlatWard(augMods) * mult);
    lockedIncWardRaw += Math.round(extractIncWardPercent(augMods) * mult);
    lockedIncBlockRaw += Math.round(extractIncBlockPercent(augMods) * mult);
    lockedFlatBlockRaw += Math.round(extractFlatBlock(augMods) * mult);
  }

  const lockedIncDef: DefenceBreakdown = {
    armour: Math.min(runeIncDef.armour, lockedIncDefRaw.armour),
    evasion: Math.min(runeIncDef.evasion, lockedIncDefRaw.evasion),
    energyShield: Math.min(runeIncDef.energyShield, lockedIncDefRaw.energyShield),
  };
  const lockedFlatDef: DefenceBreakdown = {
    armour: Math.min(runeFlatDef.armour, lockedFlatDefRaw.armour),
    evasion: Math.min(runeFlatDef.evasion, lockedFlatDefRaw.evasion),
    energyShield: Math.min(runeFlatDef.energyShield, lockedFlatDefRaw.energyShield),
  };
  const lockedFlatWard = Math.min(runeFlatWard, lockedFlatWardRaw);
  const lockedIncWard = Math.min(runeIncWard, lockedIncWardRaw);
  const lockedIncBlock = Math.min(runeIncBlock, lockedIncBlockRaw);
  const lockedFlatBlock = Math.min(runeFlatBlock, lockedFlatBlockRaw);

  // 淨底子（扣除全部現存符文，維持 displayQual）
  const cleanArmour = scaleStatWithFlatAndQuality({
    currentVal: currentArmour,
    explicitInc: explicitIncDef.armour,
    currentRuneInc: runeIncDef.armour,
    currentRuneFlat: runeFlatDef.armour,
    targetRuneInc: 0,
    targetRuneFlat: 0,
    baseQuality: displayQual,
    targetQuality: displayQual,
  });
  const cleanEvasion = scaleStatWithFlatAndQuality({
    currentVal: currentEvasion,
    explicitInc: explicitIncDef.evasion,
    currentRuneInc: runeIncDef.evasion,
    currentRuneFlat: runeFlatDef.evasion,
    targetRuneInc: 0,
    targetRuneFlat: 0,
    baseQuality: displayQual,
    targetQuality: displayQual,
  });
  const cleanEnergyShield = scaleStatWithFlatAndQuality({
    currentVal: currentEnergyShield,
    explicitInc: explicitIncDef.energyShield,
    currentRuneInc: runeIncDef.energyShield,
    currentRuneFlat: runeFlatDef.energyShield,
    targetRuneInc: 0,
    targetRuneFlat: 0,
    baseQuality: displayQual,
    targetQuality: displayQual,
  });
  const cleanTotal = cleanArmour + cleanEvasion + cleanEnergyShield;
  const cleanWard = scaleStatWithFlatAndQuality({
    currentVal: currentWard,
    explicitInc: explicitIncWard,
    currentRuneInc: runeIncWard,
    currentRuneFlat: runeFlatWard,
    targetRuneInc: 0,
    targetRuneFlat: 0,
    baseQuality: displayQual,
    targetQuality: displayQual,
  });
  const cleanBlock = scaleStatWithFlatAndQuality({
    currentVal: currentBlock,
    explicitInc: explicitIncBlock,
    currentRuneInc: runeIncBlock,
    currentRuneFlat: runeFlatBlock,
    targetRuneInc: 0,
    targetRuneFlat: 0,
    baseQuality: 0,
    targetQuality: 0,
  });
  const clean = {
    armour: cleanArmour,
    evasion: cleanEvasion,
    energyShield: cleanEnergyShield,
    totalDefense: cleanTotal,
    ward: cleanWard,
    block: cleanBlock,
  };

  const runeMult = getAugmentMultiplier(augmentEffects, 'rune');
  const idolMult = getAugmentMultiplier(augmentEffects, 'idol');

  const evaluateCombo = (combo: {
    defPercent?: number;
    flatAr?: number;
    flatEv?: number;
    flatEs?: number;
    flatWard?: number;
    wardPercent?: number;
    blockPercent?: number;
    plan: AugmentPlanItem[];
  }): ArmourEval => {
    const potAr = scaleStatWithFlatAndQuality({
      currentVal: currentArmour,
      explicitInc: explicitIncDef.armour,
      currentRuneInc: runeIncDef.armour,
      currentRuneFlat: runeFlatDef.armour,
      targetRuneInc: lockedIncDef.armour + (combo.defPercent ?? 0),
      targetRuneFlat: lockedFlatDef.armour + (combo.flatAr ?? 0),
      baseQuality: displayQual,
      targetQuality,
    });
    const potEv = scaleStatWithFlatAndQuality({
      currentVal: currentEvasion,
      explicitInc: explicitIncDef.evasion,
      currentRuneInc: runeIncDef.evasion,
      currentRuneFlat: runeFlatDef.evasion,
      targetRuneInc: lockedIncDef.evasion + (combo.defPercent ?? 0),
      targetRuneFlat: lockedFlatDef.evasion + (combo.flatEv ?? 0),
      baseQuality: displayQual,
      targetQuality,
    });
    const potEs = scaleStatWithFlatAndQuality({
      currentVal: currentEnergyShield,
      explicitInc: explicitIncDef.energyShield,
      currentRuneInc: runeIncDef.energyShield,
      currentRuneFlat: runeFlatDef.energyShield,
      targetRuneInc: lockedIncDef.energyShield + (combo.defPercent ?? 0),
      targetRuneFlat: lockedFlatDef.energyShield + (combo.flatEs ?? 0),
      baseQuality: displayQual,
      targetQuality,
    });
    const potWard = scaleStatWithFlatAndQuality({
      currentVal: currentWard,
      explicitInc: explicitIncWard,
      currentRuneInc: runeIncWard,
      currentRuneFlat: runeFlatWard,
      targetRuneInc: lockedIncWard + (combo.wardPercent ?? 0),
      targetRuneFlat: lockedFlatWard + (combo.flatWard ?? 0),
      baseQuality: displayQual,
      targetQuality,
    });
    const potBlock = scaleStatWithFlatAndQuality({
      currentVal: currentBlock,
      explicitInc: explicitIncBlock,
      currentRuneInc: runeIncBlock,
      currentRuneFlat: runeFlatBlock,
      targetRuneInc: lockedIncBlock + (combo.blockPercent ?? 0),
      targetRuneFlat: lockedFlatBlock,
      baseQuality: 0,
      targetQuality: 0,
    });

    return {
      armour: potAr,
      evasion: potEv,
      energyShield: potEs,
      totalDefense: potAr + potEv + potEs,
      ward: potWard,
      block: potBlock,
      plan: combo.plan,
    };
  };

  const targetSockets = socketAnalysis.overridableSockets;
  const armourRune = config.armourRune;
  const tier = armourRune.tier ?? 'perfect';
  const isBodyArmour = socketAnalysis.slot === 'body_armour';
  const hasShieldBlock = isShieldOrBuckler(raw) && currentBlock > 0;
  const isPureWardBase = currentTotal === 0 && currentWard > 0;
  let best: ArmourEval;

  const tierIds = TIER_AUGMENT_IDS[tier];
  const ironId = tierIds.iron;
  const ironEntry = findAugmentById(catalog, ironId);
  const ironVal = getAugmentScalarValue(catalog, ironId, 'def_percent', 20);
  const foundationsEntry = findAugmentById(catalog, AUGMENT_IDS.foundations);
  const foundAr = getAugmentScalarValue(catalog, AUGMENT_IDS.foundations, 'flat_armour', 30);
  const foundEv = getAugmentScalarValue(catalog, AUGMENT_IDS.foundations, 'flat_evasion', 30);
  const foundEs = getAugmentScalarValue(catalog, AUGMENT_IDS.foundations, 'flat_es', 10);
  const wardFlatId = tierIds.ward;
  const wardFlatEntry = findAugmentById(catalog, wardFlatId);
  const wardFlatVal = getAugmentScalarValue(catalog, wardFlatId, 'flat_ward', 30);
  const wardPctEntry = findAugmentById(catalog, AUGMENT_IDS.wardingReinforcement);
  const wardPctVal = getEffectScalarValue(
    getAugmentEffect(wardPctEntry, 'ward_percent') ?? { kind: 'ward_percent', value: 20 },
  );
  const oxEntry = findAugmentById(catalog, AUGMENT_IDS.oxIdol);
  const oxVal = getEffectScalarValue(
    getAugmentEffect(oxEntry, 'block_percent') ?? { kind: 'block_percent', value: 15 },
  );

  const evaluateBestWard = (): ArmourEval => {
    const flatAllowed = isAugmentAllowedOnItem(wardFlatEntry, socketAnalysis);
    const pctAllowed = isAugmentAllowedOnItem(wardPctEntry, socketAnalysis);
    let chosen: ArmourEval | null = null;
    for (let flatCount = 0; flatCount <= targetSockets; flatCount++) {
      const pctCount = targetSockets - flatCount;
      if (flatCount > 0 && !flatAllowed) continue;
      if (pctCount > 0 && !pctAllowed) continue;
      const plan: AugmentPlanItem[] = [];
      if (flatCount > 0) {
        plan.push({
          augmentId: wardFlatId,
          name: wardFlatEntry?.name ?? wardFlatId,
          augmentType: 'rune',
          count: flatCount,
        });
      }
      if (pctCount > 0) {
        plan.push({
          augmentId: AUGMENT_IDS.wardingReinforcement,
          name: wardPctEntry?.name ?? 'Warding Rune of Reinforcement',
          augmentType: 'rune',
          count: pctCount,
        });
      }
      const candidate = evaluateCombo({
        flatWard: Math.round(flatCount * wardFlatVal * runeMult),
        wardPercent: Math.round(pctCount * wardPctVal * runeMult),
        plan,
      });
      if (!chosen || candidate.ward > chosen.ward) {
        chosen = candidate;
      }
    }
    return chosen ?? evaluateCombo({ plan: [] });
  };

  if (targetSockets === 0 || armourRune.type === 'none') {
    best = evaluateCombo({ plan: [] });
  } else if (armourRune.type === 'auto_def') {
    // 純符文保護底子（AR=EV=ES=0）在「最高總防禦」下自動套用最佳符文保護配法，開箱即用
    if (isPureWardBase) {
      best = evaluateBestWard();
    } else {
      const ironAllowed = isAugmentAllowedOnItem(ironEntry, socketAnalysis);
      const fullIron = ironAllowed
        ? evaluateCombo({
            defPercent: Math.round(targetSockets * ironVal * runeMult),
            plan: [
              {
                augmentId: ironId,
                name: ironEntry?.name ?? ironId,
                augmentType: 'rune',
                count: targetSockets,
              },
            ],
          })
        : evaluateCombo({ plan: [] });
      best = fullIron;
      if (isBodyArmour && isAugmentAllowedOnItem(foundationsEntry, socketAnalysis)) {
        const remaining = targetSockets - 1;
        const plan: AugmentPlanItem[] = [
          {
            augmentId: AUGMENT_IDS.foundations,
            name: foundationsEntry?.name ?? 'Rune of Foundations',
            augmentType: 'rune',
            count: 1,
          },
        ];
        if (remaining > 0 && ironAllowed) {
          plan.push({
            augmentId: ironId,
            name: ironEntry?.name ?? ironId,
            augmentType: 'rune',
            count: remaining,
          });
        }
        const withFoundations = evaluateCombo({
          defPercent: ironAllowed ? Math.round(remaining * ironVal * runeMult) : 0,
          flatAr: Math.round(foundAr * runeMult),
          flatEv: Math.round(foundEv * runeMult),
          flatEs: Math.round(foundEs * runeMult),
          plan,
        });
        const explicitFocus = getEffectiveArmourDefenseFocus(armourRune);
        const nativeDims = ARMOUR_DEFENSE_FOCUS_ORDER.filter(
          (dim) => clean[ARMOUR_DEFENSE_FIELD[dim]] > 0,
        );
        const scoringDims = explicitFocus ?? (nativeDims.length > 0 ? nativeDims : undefined);
        if (
          sumFocusedArmourDefense(withFoundations, scoringDims) >
          sumFocusedArmourDefense(best, scoringDims)
        ) {
          best = withFoundations;
        }
      }
    }
  } else if (armourRune.type === 'auto_ward') {
    best = evaluateBestWard();
  } else if (armourRune.type === 'def_percent') {
    const augId =
      armourRune.augmentId ??
      (armourRune.value <= 16
        ? AUGMENT_IDS.iron
        : armourRune.value <= 18
          ? AUGMENT_IDS.greaterIron
          : AUGMENT_IDS.perfectIron);
    const entry = findAugmentById(catalog, augId);
    best = isAugmentAllowedOnItem(entry, socketAnalysis)
      ? evaluateCombo({
          defPercent: Math.round(targetSockets * armourRune.value * runeMult),
          plan: [
            {
              augmentId: augId,
              name: entry?.name ?? 'Perfect Iron Rune',
              augmentType: 'rune',
              count: targetSockets,
            },
          ],
        })
      : evaluateCombo({ plan: [] });
  } else if (armourRune.type === 'flat_def') {
    // Rune of Foundations 僅適用於胸甲且上限 1 顆；非胸甲或不允許鑲嵌時安全退回空配法
    if (isBodyArmour && isAugmentAllowedOnItem(foundationsEntry, socketAnalysis)) {
      best = evaluateCombo({
        flatAr: Math.round(foundAr * runeMult),
        flatEv: Math.round(foundEv * runeMult),
        flatEs: Math.round(foundEs * runeMult),
        plan: [
          {
            augmentId: AUGMENT_IDS.foundations,
            name: foundationsEntry?.name ?? 'Rune of Foundations',
            augmentType: 'rune',
            count: 1,
          },
        ],
      });
    } else {
      best = evaluateCombo({ plan: [] });
    }
  } else if (armourRune.type === 'flat_ward') {
    const augId =
      armourRune.augmentId ??
      (armourRune.value <= 20
        ? AUGMENT_IDS.ward
        : armourRune.value <= 25
          ? AUGMENT_IDS.greaterWard
          : AUGMENT_IDS.perfectWard);
    const entry = findAugmentById(catalog, augId);
    best = isAugmentAllowedOnItem(entry, socketAnalysis)
      ? evaluateCombo({
          flatWard: Math.round(targetSockets * armourRune.value * runeMult),
          plan: [
            {
              augmentId: augId,
              name: entry?.name ?? 'Perfect Ward Rune',
              augmentType: 'rune',
              count: targetSockets,
            },
          ],
        })
      : evaluateCombo({ plan: [] });
  } else if (armourRune.type === 'ward_percent') {
    best = isAugmentAllowedOnItem(wardPctEntry, socketAnalysis)
      ? evaluateCombo({
          wardPercent: Math.round(targetSockets * armourRune.value * runeMult),
          plan: [
            {
              augmentId: AUGMENT_IDS.wardingReinforcement,
              name: wardPctEntry?.name ?? 'Warding Rune of Reinforcement',
              augmentType: 'rune',
              count: targetSockets,
            },
          ],
        })
      : evaluateCombo({ plan: [] });
  } else if (armourRune.type === 'block_percent') {
    if (hasShieldBlock && isAugmentAllowedOnItem(oxEntry, socketAnalysis)) {
      const pct = armourRune.value > 0 ? armourRune.value : oxVal;
      best = evaluateCombo({
        blockPercent: Math.round(targetSockets * pct * idolMult),
        plan: [
          {
            augmentId: AUGMENT_IDS.oxIdol,
            name: oxEntry?.name ?? 'Ox Idol',
            augmentType: 'idol',
            count: targetSockets,
          },
        ],
      });
    } else {
      best = evaluateCombo({ plan: [] });
    }
  } else {
    best = evaluateCombo({ plan: [] });
  }

  const isPureWard = currentTotal === 0 && (currentWard > 0 || best.ward > 0);
  const completionCost = computeCompletionCost({
    raw,
    itemKind: 'armour',
    socketAnalysis,
    currentQuality,
    targetQuality,
    plan: best.plan,
    rates: options?.rates,
    currencyExchangeIds: options?.currencyExchangeIds,
    socketables: catalog,
    listingPrice: options?.listingPrice,
  });

  return {
    type: 'armour',
    socketsCount: socketAnalysis.currentSockets,
    filledSocketsCount: socketAnalysis.filledSockets,
    emptySocketsCount: socketAnalysis.emptySockets,
    socketAnalysis,
    currentQuality,
    baselineQuality: displayQual,
    targetQuality,
    isPureWard,
    hasShieldBlock,
    plan: best.plan,
    ...(completionCost ? { completionCost } : {}),
    current: {
      armour: currentArmour,
      evasion: currentEvasion,
      energyShield: currentEnergyShield,
      totalDefense: currentTotal,
      ward: currentWard,
      block: currentBlock,
    },
    clean,
    potential: {
      armour: best.armour,
      evasion: best.evasion,
      energyShield: best.energyShield,
      totalDefense: best.totalDefense,
      diffTotalDefense: best.totalDefense - currentTotal,
      ward: best.ward,
      diffWard: best.ward - currentWard,
      block: best.block,
      diffBlock: best.block - currentBlock,
    },
    runeModifiers: {
      incDefPercent: Math.max(runeIncDef.armour, runeIncDef.evasion, runeIncDef.energyShield),
      flatWard: runeFlatWard,
      incWardPercent: runeIncWard,
      incBlockPercent: runeIncBlock,
    },
  };
}

export function normalizeSceptre(
  raw: RawPoeItem,
  socketAnalysis: SocketAnalysis,
  config: RuneSubstitutionConfig,
  options?: NormalizePoe2Options,
): SceptreNormalizedStats | null {
  const currentSpirit = extractSpiritProperty(raw.properties);
  if (currentSpirit <= 0) return null;

  const catalog = getActivePoE2Socketables(options?.socketables);
  const currentQuality = extractQualityPercent(raw.properties);
  const { targetQuality } = resolveTargetQuality(raw, currentQuality);

  const equipmentMods = collectEquipmentMods(raw);
  const explicitIncSpirit = extractIncSpiritPercent(equipmentMods);
  const runeIncSpirit = extractIncSpiritPercent(raw.runeMods);
  const augmentEffects = extractAugmentEffectBreakdown(equipmentMods);
  const idolMult = getAugmentMultiplier(augmentEffects, 'idol');

  const lockedAugments = getSocketedAugments(raw).filter((aug) =>
    isSocketBoundAugment(aug, catalog),
  );
  let lockedIncSpiritRaw = 0;
  for (const aug of lockedAugments) {
    const augType = inferAugmentTypeFromItem(aug, catalog);
    const mult = getAugmentMultiplier(augmentEffects, augType);
    lockedIncSpiritRaw += Math.round(
      extractIncSpiritPercent(collectSocketedSceptreMods([aug])) * mult,
    );
  }
  const lockedIncSpirit = Math.min(runeIncSpirit, lockedIncSpiritRaw);

  const cleanSpirit = scaleStatWithFlatAndQuality({
    currentVal: currentSpirit,
    explicitInc: explicitIncSpirit,
    currentRuneInc: runeIncSpirit,
    currentRuneFlat: 0,
    targetRuneInc: 0,
    targetRuneFlat: 0,
    baseQuality: currentQuality,
    targetQuality: currentQuality,
  });

  const sceptreRune = config.sceptreRune ?? DEFAULT_SCEPTRE_RUNE_CONFIG;
  const rabbitEntry = findAugmentById(catalog, AUGMENT_IDS.rabbitIdol);
  const rabbitVal = getEffectScalarValue(
    getAugmentEffect(rabbitEntry, 'spirit_percent') ?? { kind: 'spirit_percent', value: 15 },
  );

  const canUseRabbit =
    sceptreRune.type === 'spirit_percent' &&
    socketAnalysis.overridableSockets >= 1 &&
    isAugmentAllowedOnItem(rabbitEntry, socketAnalysis);
  const targetIncSpirit = canUseRabbit
    ? Math.round((sceptreRune.value > 0 ? sceptreRune.value : rabbitVal) * idolMult)
    : 0;
  const plan: AugmentPlanItem[] = canUseRabbit
    ? [
        {
          augmentId: AUGMENT_IDS.rabbitIdol,
          name: rabbitEntry?.name ?? 'Rabbit Idol',
          augmentType: 'idol',
          count: 1,
        },
      ]
    : [];

  const potentialSpirit = scaleStatWithFlatAndQuality({
    currentVal: currentSpirit,
    explicitInc: explicitIncSpirit,
    currentRuneInc: runeIncSpirit,
    currentRuneFlat: 0,
    targetRuneInc: lockedIncSpirit + targetIncSpirit,
    targetRuneFlat: 0,
    baseQuality: currentQuality,
    targetQuality,
  });

  const completionCost = computeCompletionCost({
    raw,
    itemKind: 'sceptre',
    socketAnalysis,
    currentQuality,
    targetQuality,
    plan,
    rates: options?.rates,
    currencyExchangeIds: options?.currencyExchangeIds,
    socketables: catalog,
    listingPrice: options?.listingPrice,
  });

  return {
    type: 'sceptre',
    socketsCount: socketAnalysis.currentSockets,
    filledSocketsCount: socketAnalysis.filledSockets,
    emptySocketsCount: socketAnalysis.emptySockets,
    socketAnalysis,
    currentQuality,
    baselineQuality: currentQuality,
    targetQuality,
    plan,
    ...(completionCost ? { completionCost } : {}),
    current: { spirit: currentSpirit },
    clean: { spirit: cleanSpirit },
    potential: {
      spirit: potentialSpirit,
      diffSpirit: potentialSpirit - currentSpirit,
    },
    runeModifiers: {
      incSpiritPercent: runeIncSpirit,
    },
  };
}
