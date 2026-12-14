/**
 * PoE 2 1.0 攻擊武器符文覆寫試算與自動最佳配符引擎（ADR-0027）。
 *
 * 支援：
 * - 完整淨底還原（物傷 %、局部物理點傷、元素點傷、混沌點傷、局部攻速 %）
 * - 三種局部增幅放大係數分流（泛用 / 僅符文 / 僅靈魂核心）
 * - 可達品質上限推算（如 Maximum Quality is 40%）
 * - 兩種穩定自動最佳模式（`auto_dps` 排除混沌、`auto_phys` 純物理）＋ 正交 `allowApsCore`（上限 1 顆克特帕托）
 * - 同時輸出 DPS 與單次傷害（DPH / Phys DPH）及補裝／落地總成本
 */
import { computeCompletionCost } from './completion-cost';
import {
  collectSocketedWeaponMods,
  extractAps,
  extractAugmentEffectBreakdown,
  extractIncPhysPercent,
  extractLocalIncAttackSpeedPercent,
  extractQualityPercent,
  extractRuneFlatChaosAvg,
  extractRuneFlatElemAvg,
  extractRuneFlatPhysAvg,
  getAugmentMultiplier,
  type AugmentEffectBreakdown,
} from './mod-extractors';
import {
  collectEquipmentMods,
  getSocketedAugments,
  isSocketBoundAugment,
  resolveTargetQuality,
} from './slot-and-sockets';
import {
  AUGMENT_IDS,
  findAugmentById,
  getActivePoE2Socketables,
  getAugmentEffect,
  getEffectScalarValue,
  inferAugmentTypeFromItem,
  isAugmentAllowedOnItem,
} from './socketables';
import type {
  AugmentPlanItem,
  NormalizePoe2Options,
  PoE2AugmentType,
  PoE2SocketablesArtifact,
  RawPoeItem,
  RuneSubstitutionConfig,
  SocketAnalysis,
  WeaponNormalizedStats,
  WeaponRuneConfig,
} from './types';

function roundToTwo(num: number): number {
  return Math.round(num * 100) / 100;
}

interface WeaponRuneCandidate {
  augmentId: string;
  name: string;
  augmentType: PoE2AugmentType;
  kind: 'phys_percent' | 'flat_phys' | 'flat_elem' | 'flat_chaos';
  value: number;
  limit?: number;
}

interface WeaponPlanEval {
  pdps: number;
  edps: number;
  chaosDps: number;
  dps: number;
  aps: number;
  dph: number;
  pdph: number;
  plan: AugmentPlanItem[];
}

function buildManualCandidate(
  weaponRune: WeaponRuneConfig,
  catalog: PoE2SocketablesArtifact,
): WeaponRuneCandidate | null {
  if (weaponRune.type === 'none' || weaponRune.type === 'auto_dps' || weaponRune.type === 'auto_phys') {
    return null;
  }

  const defaultIdByType = (): string => {
    if (weaponRune.augmentId) return weaponRune.augmentId;
    switch (weaponRune.type) {
      case 'phys_percent':
        return weaponRune.value <= 18 ? AUGMENT_IDS.greaterIron : AUGMENT_IDS.perfectIron;
      case 'flat_phys':
        return AUGMENT_IDS.greaterTempered;
      case 'flat_fire':
        return weaponRune.value <= 15 ? AUGMENT_IDS.greaterDesert : AUGMENT_IDS.perfectDesert;
      case 'flat_cold':
        return weaponRune.value <= 13 ? AUGMENT_IDS.greaterGlacial : AUGMENT_IDS.perfectGlacial;
      case 'flat_lightning':
        return weaponRune.value <= 16 ? AUGMENT_IDS.greaterStorm : AUGMENT_IDS.perfectStorm;
      case 'flat_chaos':
        return AUGMENT_IDS.citaqualotlChaos;
      default:
        return AUGMENT_IDS.perfectIron;
    }
  };

  const augmentId = defaultIdByType();
  const entry = findAugmentById(catalog, augmentId);
  const kindMap: Record<
    Exclude<WeaponRuneConfig['type'], 'none' | 'auto_dps' | 'auto_phys'>,
    WeaponRuneCandidate['kind']
  > = {
    phys_percent: 'phys_percent',
    flat_phys: 'flat_phys',
    flat_fire: 'flat_elem',
    flat_cold: 'flat_elem',
    flat_lightning: 'flat_elem',
    flat_chaos: 'flat_chaos',
  };

  return {
    augmentId,
    name: entry?.name ?? augmentId,
    augmentType: entry?.augmentType ?? (weaponRune.type === 'flat_chaos' ? 'soul_core' : 'rune'),
    kind: kindMap[weaponRune.type],
    value: weaponRune.value,
    limit: entry?.limit,
  };
}

function getAutoCandidates(
  mode: 'auto_dps' | 'auto_phys',
  catalog: PoE2SocketablesArtifact,
): WeaponRuneCandidate[] {
  const iron = findAugmentById(catalog, AUGMENT_IDS.perfectIron);
  const tempered = findAugmentById(catalog, AUGMENT_IDS.greaterTempered);
  const storm = findAugmentById(catalog, AUGMENT_IDS.perfectStorm);

  const physPct = getEffectScalarValue(getAugmentEffect(iron, 'phys_percent') ?? { kind: 'phys_percent', value: 20 });
  const physFlat = getEffectScalarValue(getAugmentEffect(tempered, 'flat_phys') ?? { kind: 'flat_phys', range: [9, 12] });
  const stormFlat = getEffectScalarValue(getAugmentEffect(storm, 'flat_lightning') ?? { kind: 'flat_lightning', range: [1, 40] });

  const candidates: WeaponRuneCandidate[] = [
    {
      augmentId: AUGMENT_IDS.perfectIron,
      name: iron?.name ?? 'Perfect Iron Rune',
      augmentType: iron?.augmentType ?? 'rune',
      kind: 'phys_percent',
      value: physPct,
    },
    {
      augmentId: AUGMENT_IDS.greaterTempered,
      name: tempered?.name ?? 'Greater Tempered Rune',
      augmentType: tempered?.augmentType ?? 'rune',
      kind: 'flat_phys',
      value: physFlat,
    },
  ];

  if (mode === 'auto_dps') {
    candidates.push({
      augmentId: AUGMENT_IDS.perfectStorm,
      name: storm?.name ?? 'Perfect Storm Rune',
      augmentType: storm?.augmentType ?? 'rune',
      kind: 'flat_elem',
      value: stormFlat,
    });
  }

  return candidates;
}

export function normalizeWeapon(
  raw: RawPoeItem,
  socketAnalysis: SocketAnalysis,
  config: RuneSubstitutionConfig,
  options?: NormalizePoe2Options,
): WeaponNormalizedStats {
  const catalog = getActivePoE2Socketables(options?.socketables);
  const currentPdps = raw.extended?.pdps ?? 0;
  const currentEdps = raw.extended?.edps ?? 0;
  const currentDps = raw.extended?.dps ?? currentPdps + currentEdps;
  const currentAps = extractAps(raw.properties);
  const currentQuality = extractQualityPercent(raw.properties);
  const isCraftingLocked = socketAnalysis.isCraftingLocked;
  // 官方 extended.pdps / extended.dps 對未鎖定且品質 < 20% 的武器已自動對齊至 20% 品質
  const baselineQuality =
    raw.extended?.dps !== undefined || raw.extended?.pdps !== undefined
      ? isCraftingLocked
        ? currentQuality
        : Math.max(20, currentQuality)
      : currentQuality;
  const { targetQuality } = resolveTargetQuality(raw, currentQuality);

  const equipmentMods = collectEquipmentMods(raw);

  // 1. 裝備自身詞綴：局部物傷 %、局部攻速 %、三種增幅放大係數
  const explicitIncPhys = extractIncPhysPercent(equipmentMods);
  const explicitIncAps = extractLocalIncAttackSpeedPercent(equipmentMods);
  const augmentEffects = extractAugmentEffectBreakdown(equipmentMods);

  // 2. 現有符文詞綴：物傷 %、物理點傷、元素點傷、混沌點傷、局部攻速 %
  const runeIncPhys = extractIncPhysPercent(raw.runeMods);
  const runeFlatPhysAvg = extractRuneFlatPhysAvg(raw.runeMods);
  const runeFlatElemAvg = extractRuneFlatElemAvg(raw.runeMods);
  const runeFlatChaosAvg = extractRuneFlatChaosAvg(raw.runeMods);
  const runeIncAps = extractLocalIncAttackSpeedPercent(raw.runeMods);

  const runeFlatElemDps = roundToTwo(runeFlatElemAvg * currentAps);
  const runeFlatChaosDps = roundToTwo(runeFlatChaosAvg * currentAps);

  // 3. 插槽綁定增幅的固有貢獻（逐顆依其增幅類型計算放大倍率）
  const lockedAugments = getSocketedAugments(raw).filter((aug) =>
    isSocketBoundAugment(aug, catalog),
  );
  let lockedIncPhysRaw = 0;
  let lockedFlatPhysRaw = 0;
  let lockedFlatElemRaw = 0;
  let lockedFlatChaosRaw = 0;
  let lockedIncApsRaw = 0;

  for (const aug of lockedAugments) {
    const augType = inferAugmentTypeFromItem(aug, catalog);
    const mult = getAugmentMultiplier(augmentEffects, augType);
    const augMods = collectSocketedWeaponMods([aug]);
    lockedIncPhysRaw += Math.round(extractIncPhysPercent(augMods) * mult);
    lockedFlatPhysRaw += extractRuneFlatPhysAvg(augMods) * mult;
    lockedFlatElemRaw += extractRuneFlatElemAvg(augMods) * mult;
    lockedFlatChaosRaw += extractRuneFlatChaosAvg(augMods) * mult;
    lockedIncApsRaw += Math.round(extractLocalIncAttackSpeedPercent(augMods) * mult);
  }

  const lockedIncPhys = Math.min(runeIncPhys, lockedIncPhysRaw);
  const lockedFlatPhysAvg = Math.min(runeFlatPhysAvg, lockedFlatPhysRaw);
  const lockedFlatElemAvg = Math.min(runeFlatElemAvg, lockedFlatElemRaw);
  const lockedFlatChaosAvg = Math.min(runeFlatChaosAvg, lockedFlatChaosRaw);
  const lockedIncAps = Math.min(runeIncAps, lockedIncApsRaw);

  // 4. 攻速與品質倍率基礎
  const totalApsScale = 1 + (explicitIncAps + runeIncAps) / 100;
  const cleanApsScale = 1 + explicitIncAps / 100;
  const cleanApsRatio = totalApsScale > 0 ? cleanApsScale / totalApsScale : 1;
  const cleanAps = roundToTwo(currentAps * cleanApsRatio);

  const baseQualScale = 1 + baselineQuality / 100;
  const targetQualScale = 1 + targetQuality / 100;

  // 5. 物理、元素、混沌淨底子（扣除全部現存符文）
  const totalPhysScale = 1 + (explicitIncPhys + runeIncPhys) / 100;
  const cleanPhysScale = 1 + explicitIncPhys / 100;

  // 推算未含符文物理點傷的「純底子物理均傷（含裝備自身平傷、未乘物傷%與品質）」
  const currentBasePhysAvg =
    currentPdps > 0 && totalPhysScale > 0 && baseQualScale > 0 && currentAps > 0
      ? currentPdps / (totalPhysScale * baseQualScale * currentAps)
      : 0;
  const cleanBasePhysAvg = Math.max(0, currentBasePhysAvg - runeFlatPhysAvg);

  const cleanPdps =
    currentPdps > 0 && totalPhysScale > 0
      ? runeFlatPhysAvg > 0
        ? roundToTwo(cleanBasePhysAvg * cleanPhysScale * baseQualScale * (currentAps * cleanApsRatio))
        : roundToTwo(((currentPdps * cleanPhysScale) / totalPhysScale) * cleanApsRatio)
      : 0;

  const baseEdpsWithoutRuneFlat = Math.max(0, currentEdps - runeFlatElemDps);
  const cleanEdps = Math.max(0, roundToTwo(baseEdpsWithoutRuneFlat * cleanApsRatio));

  const currentOtherDps = Math.max(0, roundToTwo(currentDps - currentPdps - currentEdps));
  const baseOtherWithoutRuneChaos = Math.max(0, currentOtherDps - runeFlatChaosDps);
  const cleanOtherDps = Math.max(0, roundToTwo(baseOtherWithoutRuneChaos * cleanApsRatio));
  const cleanDps = roundToTwo(cleanPdps + cleanEdps + cleanOtherDps);

  const currentDph = currentAps > 0 ? roundToTwo(currentDps / currentAps) : 0;
  const currentPdph = currentAps > 0 ? roundToTwo(currentPdps / currentAps) : 0;
  const cleanDph = cleanAps > 0 ? roundToTwo(cleanDps / cleanAps) : 0;
  const cleanPdph = cleanAps > 0 ? roundToTwo(cleanPdps / cleanAps) : 0;

  // 6. 評估任意候選配符組合的函式
  const evaluatePlan = (
    apsCoreCount: number,
    primaryCandidate: WeaponRuneCandidate | null,
    primaryCount: number,
  ): WeaponPlanEval => {
    const quipolatl = findAugmentById(catalog, AUGMENT_IDS.quipolatl);
    const quipolatlVal = getEffectScalarValue(
      getAugmentEffect(quipolatl, 'aps_percent') ?? { kind: 'aps_percent', value: 5 },
    );
    const soulCoreMult = getAugmentMultiplier(augmentEffects, 'soul_core');
    const addedIncAps =
      apsCoreCount > 0 ? Math.round(apsCoreCount * quipolatlVal * soulCoreMult) : 0;

    const potApsScale = 1 + (explicitIncAps + lockedIncAps + addedIncAps) / 100;
    const potApsRatio = totalApsScale > 0 ? potApsScale / totalApsScale : 1;
    const potApsExact = currentAps * potApsRatio;
    const potAps = roundToTwo(potApsExact);

    let addedIncPhys = 0;
    let addedFlatPhys = 0;
    let addedFlatElem = 0;
    let addedFlatChaos = 0;

    if (primaryCandidate && primaryCount > 0) {
      const mult = getAugmentMultiplier(augmentEffects, primaryCandidate.augmentType);
      if (primaryCandidate.kind === 'phys_percent') {
        addedIncPhys = Math.round(primaryCount * primaryCandidate.value * mult);
      } else if (primaryCandidate.kind === 'flat_phys') {
        addedFlatPhys = primaryCount * primaryCandidate.value * mult;
      } else if (primaryCandidate.kind === 'flat_elem') {
        addedFlatElem = primaryCount * primaryCandidate.value * mult;
      } else if (primaryCandidate.kind === 'flat_chaos') {
        addedFlatChaos = primaryCount * primaryCandidate.value * mult;
      }
    }

    const potPhysScale = 1 + (explicitIncPhys + lockedIncPhys + addedIncPhys) / 100;
    const qualRatio = baseQualScale > 0 ? targetQualScale / baseQualScale : 1;

    let potPdps = 0;
    if (runeFlatPhysAvg > 0 || lockedFlatPhysAvg > 0 || addedFlatPhys > 0) {
      potPdps = roundToTwo(
        (cleanBasePhysAvg + lockedFlatPhysAvg + addedFlatPhys) *
          potPhysScale *
          targetQualScale *
          potApsExact,
      );
    } else if (currentPdps > 0 && totalPhysScale > 0) {
      potPdps = roundToTwo(
        ((currentPdps * potPhysScale) / totalPhysScale) * qualRatio * potApsRatio,
      );
    }

    const potEdps = Math.max(
      0,
      roundToTwo(
        baseEdpsWithoutRuneFlat * potApsRatio + (lockedFlatElemAvg + addedFlatElem) * potApsExact,
      ),
    );

    const potChaosAndOtherDps = Math.max(
      0,
      roundToTwo(
        baseOtherWithoutRuneChaos * potApsRatio +
          (lockedFlatChaosAvg + addedFlatChaos) * potApsExact,
      ),
    );

    const potDps = roundToTwo(potPdps + potEdps + potChaosAndOtherDps);
    const potDph = potApsExact > 0 ? roundToTwo(potDps / potApsExact) : 0;
    const potPdph = potApsExact > 0 ? roundToTwo(potPdps / potApsExact) : 0;

    const plan: AugmentPlanItem[] = [];
    if (apsCoreCount > 0) {
      plan.push({
        augmentId: AUGMENT_IDS.quipolatl,
        name: quipolatl?.name ?? 'Soul Core of Quipolatl',
        augmentType: 'soul_core',
        count: apsCoreCount,
      });
    }
    if (primaryCandidate && primaryCount > 0) {
      plan.push({
        augmentId: primaryCandidate.augmentId,
        name: primaryCandidate.name,
        augmentType: primaryCandidate.augmentType,
        count: primaryCount,
      });
    }

    return {
      pdps: potPdps,
      edps: potEdps,
      chaosDps: potChaosAndOtherDps,
      dps: potDps,
      aps: potAps,
      dph: potDph,
      pdph: potPdph,
      plan,
    };
  };

  // 7. 依使用者模式決定候選並取最佳解
  const targetSockets = socketAnalysis.overridableSockets;
  const weaponRune = config.weaponRune;
  let best: WeaponPlanEval;

  if (targetSockets === 0 || weaponRune.type === 'none') {
    best = evaluatePlan(0, null, 0);
  } else {
    const quipolatlAllowed = isAugmentAllowedOnItem(
      findAugmentById(catalog, AUGMENT_IDS.quipolatl),
      socketAnalysis,
    );
    const allowAps = Boolean(weaponRune.allowApsCore) && quipolatlAllowed;
    const apsOptions = allowAps ? [0, 1] : [0];

    if (weaponRune.type === 'auto_dps' || weaponRune.type === 'auto_phys') {
      const candidates = getAutoCandidates(weaponRune.type, catalog).filter((cand) =>
        isAugmentAllowedOnItem(findAugmentById(catalog, cand.augmentId), socketAnalysis),
      );
      const isBetter = (a: WeaponPlanEval, b: WeaponPlanEval): boolean =>
        weaponRune.type === 'auto_phys' ? a.pdps > b.pdps : a.dps > b.dps;

      let chosen: WeaponPlanEval | null = null;
      for (const apsCount of apsOptions) {
        const remaining = targetSockets - apsCount;
        if (remaining === 0 || candidates.length === 0) {
          const ev = evaluatePlan(apsCount, null, 0);
          if (!chosen || isBetter(ev, chosen)) chosen = ev;
          continue;
        }
        // 支援單一候選填滿，以及多孔時「鐵符文 + 物理點傷 / 暴風」的同類混插比較
        for (const cand of candidates) {
          const count = cand.limit ? Math.min(remaining, cand.limit) : remaining;
          const ev = evaluatePlan(apsCount, cand, count);
          if (!chosen || isBetter(ev, chosen)) chosen = ev;
        }
      }
      best = chosen ?? evaluatePlan(0, null, 0);
    } else {
      const rawManual = buildManualCandidate(weaponRune, catalog);
      const manual =
        rawManual && isAugmentAllowedOnItem(findAugmentById(catalog, rawManual.augmentId), socketAnalysis)
          ? rawManual
          : null;
      let chosen: WeaponPlanEval | null = null;
      for (const apsCount of apsOptions) {
        const remaining = targetSockets - apsCount;
        const count =
          manual && remaining > 0
            ? manual.limit
              ? Math.min(remaining, manual.limit)
              : remaining
            : 0;
        const ev = evaluatePlan(apsCount, manual, count);
        if (!chosen || ev.dps > chosen.dps) chosen = ev;
      }
      best = chosen ?? evaluatePlan(0, null, 0);
    }
  }

  const diffDps = roundToTwo(best.dps - currentDps);
  const completionCost = computeCompletionCost({
    raw,
    itemKind: 'weapon',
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
    type: 'weapon',
    socketsCount: socketAnalysis.currentSockets,
    filledSocketsCount: socketAnalysis.filledSockets,
    emptySocketsCount: socketAnalysis.emptySockets,
    socketAnalysis,
    baselineQuality,
    targetQuality,
    plan: best.plan,
    ...(completionCost ? { completionCost } : {}),
    current: {
      pdps: currentPdps,
      edps: currentEdps,
      dps: currentDps,
      aps: currentAps,
      dph: currentDph,
      pdph: currentPdph,
    },
    clean: {
      pdps: cleanPdps,
      edps: cleanEdps,
      dps: cleanDps,
      aps: cleanAps,
      dph: cleanDph,
      pdph: cleanPdph,
    },
    potential: {
      pdps: best.pdps,
      edps: best.edps,
      dps: best.dps,
      aps: best.aps,
      dph: best.dph,
      pdph: best.pdph,
      diffDps,
    },
    runeModifiers: {
      incPhysPercent: runeIncPhys,
      flatPhysAvg: runeFlatPhysAvg,
      flatElemDps: runeFlatElemDps,
      flatChaosDps: runeFlatChaosDps,
      incApsPercent: runeIncAps,
    },
  };
}
