import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_UI_RUNE_SELECTION,
  FALLBACK_POE2_SOCKETABLES,
  evaluateRuneOverrideBatch,
  evaluateRuneOverrideItem,
  formatRuneOverrideItemSummary,
  formatWeaponRuneHelpText,
  materializeRuneSelection,
  parsePersistedRuneSelection,
  serializeRuneSelection,
  type PoE2SocketablesArtifact,
  type RawPoeItem,
  type RuneOverrideSelection,
} from '@/utils/poe2-item-normalizer';
import type { CurrencyRateSnapshot } from '@/utils/price-comparison';

const rates: CurrencyRateSnapshot = {
  primary: 'exalted',
  rates: { exalted: 1, divine: 100, artificers: 5, whetstone: 0.5, 'perfect-storm-rune': 10 },
};

const dagger: RawPoeItem = {
  realm: 'poe2',
  baseType: 'Expert Dagger',
  sockets: [{ group: 0, type: 'rune' }],
  properties: [
    { name: 'Quality', type: 6, values: [['+20%', 1]] },
    { name: 'Attacks per Second', type: 13, values: [['2.00', 0]] },
  ],
  extended: { dps: 200, pdps: 200, edps: 0 },
};

const helmet: RawPoeItem = {
  realm: 'poe2',
  baseType: 'Expert Iron Helmet',
  sockets: [{ group: 0, type: 'rune' }],
  properties: [
    { name: 'Quality', type: 6, values: [['+20%', 1]] },
    { name: 'Armour', type: 16, values: [['300', 1]] },
  ],
};

const lightning: RuneOverrideSelection = {
  ...DEFAULT_UI_RUNE_SELECTION,
  weaponRune: { type: 'flat_lightning', tier: 'perfect' },
};

/** 只改完美暴風符文電傷數值的規格表（其餘與內建一致） */
function withStormRange(range: readonly [number, number]): PoE2SocketablesArtifact {
  return {
    ...FALLBACK_POE2_SOCKETABLES,
    entries: FALLBACK_POE2_SOCKETABLES.entries.map((entry) =>
      entry.id === 'Metadata/Items/SoulCores/RuneLightningPerfect'
        ? {
            ...entry,
            targets: entry.targets.map((target) => ({
              ...target,
              effects: target.effects.map((effect) =>
                effect.kind === 'flat_lightning' ? { ...effect, range } : effect,
              ),
            })),
          }
        : entry,
    ),
  };
}

describe('Rune Override sealed module (issue #110)', () => {
  it('resolves augment values from the catalog it is given, not from the selection', () => {
    const bundled = evaluateRuneOverrideItem(dagger, lightning, { rates });
    const doubled = evaluateRuneOverrideItem(dagger, lightning, {
      rates,
      socketables: withStormRange([2, 80]),
    });
    expect(bundled?.stats.type).toBe('weapon');
    // 完美暴風 1–40（均 20.5）× 2.00 APS = +41 電 DPS；2–80（均 41）= +82
    expect(bundled?.metrics.potential_edps).toBe(41);
    expect(doubled?.metrics.potential_edps).toBe(82);
  });

  it('changes the help text when the catalog changes', () => {
    expect(formatWeaponRuneHelpText('perfect', withStormRange([2, 80]))).toContain('2–80');
    expect(formatWeaponRuneHelpText('perfect')).toContain('1–40');
  });

  it('computes cp_ratio from the effective cost (listing plus completion cost)', () => {
    const evaluation = evaluateRuneOverrideItem(dagger, lightning, {
      rates,
      listingPrice: { amount: 30, currency: 'exalted' },
    });
    // 241 DPS / (30 掛單 + 10 完美暴風符文)
    expect(evaluation?.stats.completionCost?.effectivePrimary).toBe(40);
    expect(evaluation?.cpRatio).toBeCloseTo(241 / 40, 6);
  });

  it('leaves cp_ratio undefined when the item has no usable price', () => {
    const unpriced = evaluateRuneOverrideItem(dagger, lightning, { rates });
    const noRates = evaluateRuneOverrideItem(dagger, lightning, {
      listingPrice: { amount: 30, currency: 'exalted' },
    });
    const unknownCurrency = evaluateRuneOverrideItem(dagger, lightning, {
      rates,
      listingPrice: { amount: 30, currency: 'mirror-shard' },
    });
    expect(unpriced?.cpRatio).toBeUndefined();
    expect(noRates?.cpRatio).toBeUndefined();
    expect(unknownCurrency?.cpRatio).toBeUndefined();
  });

  it('takes a listing in the primary currency at face value even when the rate table omits it', () => {
    const evaluation = evaluateRuneOverrideItem(dagger, lightning, {
      rates: { primary: 'divine', rates: { exalted: 0.01 } },
      listingPrice: { amount: 2, currency: 'divine' },
    });
    expect(evaluation?.cpRatio).toBeCloseTo(241 / 2, 6);
  });

  it('evaluates a batch with per-entry metrics and presence', () => {
    const batch = evaluateRuneOverrideBatch(
      [
        { id: 'w', item: dagger, listingPrice: { amount: 30, currency: 'exalted' } },
        { id: 'h', item: helmet },
        { id: 'x', item: { realm: 'poe2', baseType: 'Ruby' } },
      ],
      DEFAULT_UI_RUNE_SELECTION,
      { rates },
    );
    expect([...batch.byId.keys()]).toEqual(['w', 'h']);
    expect(batch.presence).toMatchObject({
      total: 2,
      hasWeapons: true,
      hasArmours: true,
      hasSceptres: false,
      hasWard: false,
      hasShieldBlock: false,
    });
    expect([...batch.presence.presentDefenses]).toEqual(['armour']);
    expect(batch.byId.get('h')?.metrics.potential_def).toBeGreaterThan(300);
    expect(batch.byId.get('h')?.metrics.potential_dps).toBeUndefined();
    expect(batch.byId.get('h')?.cpRatio).toBeUndefined();
  });

  it('formats an override summary straight from the item and its price', () => {
    const summary = formatRuneOverrideItemSummary(dagger, lightning, {
      rates,
      listingPrice: { amount: 30, currency: 'exalted' },
    });
    expect(summary?.valueText).toBe('241');
    expect(summary?.planText).toContain('Perfect Storm Rune');
  });

  it('migrates legacy persisted keys into a symbolic selection and round-trips it', () => {
    const migrated = materializeRuneSelection(
      parsePersistedRuneSelection({
        weaponKey: 'auto_phys',
        weaponAllowChaosCore: true,
        armourKey: 'auto_block',
        sceptreKey: 'spirit_15',
      }),
    );
    expect(migrated.weaponRune).toEqual({
      type: 'phys_percent',
      tier: 'perfect',
      allowApsCore: false,
      allowChaosCore: false,
    });
    expect(migrated.armourRune).toEqual({ type: 'block_percent', tier: 'perfect' });
    expect(migrated.sceptreRune).toEqual({ type: 'spirit_percent' });
    expect(
      materializeRuneSelection(parsePersistedRuneSelection(serializeRuneSelection(migrated))),
    ).toEqual(migrated);
    expect(parsePersistedRuneSelection({ weaponKey: 'not-a-key' })).toBeNull();
  });

  it('keeps every Rune Override internal behind the public entry', () => {
    const root = join(__dirname, '..');
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        if (name === 'node_modules' || name.startsWith('.')) continue;
        const full = join(dir, name);
        if (statSync(full).isDirectory()) walk(full);
        else if (/\.(ts|vue)$/.test(name)) {
          const rel = relative(root, full).replaceAll('\\', '/');
          if (rel.startsWith('utils/poe2-normalizer/') || rel === 'utils/poe2-item-normalizer.ts') {
            continue;
          }
          if (readFileSync(full, 'utf8').includes('utils/poe2-normalizer/')) offenders.push(rel);
        }
      }
    };
    for (const dir of ['entrypoints', 'components', 'utils', 'composables']) {
      try {
        walk(join(root, dir));
      } catch {
        // 目錄不存在時略過
      }
    }
    expect(offenders).toEqual([]);
  });
});
