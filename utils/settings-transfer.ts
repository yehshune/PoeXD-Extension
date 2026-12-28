import {
  PREFERENCE_NAMES,
  getDefaultPreferences,
  isGlobalPreference,
  type GlobalPreferences,
  type Preferences,
  type VersionedPreferences,
} from './preferences-contract';
import type { PreferencesModule, PreferencesUpdateOutcome } from './preferences';
import type { PoeVersion } from './trade-context';

export const SETTINGS_EXPORT_FORMAT = 'poexd-settings';
const SCHEMA_VERSION = 2;
const PREFERENCE_NAME_SET = new Set<string>(PREFERENCE_NAMES);

export interface SettingsExportV1 {
  format: typeof SETTINGS_EXPORT_FORMAT;
  schemaVersion: 1;
  gameVersion: PoeVersion;
  exportedAt: string;
  preferences: Readonly<Preferences>;
}

export interface SettingsExportV2 {
  format: typeof SETTINGS_EXPORT_FORMAT;
  schemaVersion: typeof SCHEMA_VERSION;
  exportedAt: string;
  global: GlobalPreferences;
  poe1: VersionedPreferences;
  poe2: VersionedPreferences;
}

export type SettingsExport = SettingsExportV2;

export type ParsedSettingsImport =
  | {
      version: 1;
      preferences: Partial<Preferences>;
    }
  | {
      version: 2;
      global: Partial<GlobalPreferences>;
      poe1: Partial<VersionedPreferences>;
      poe2: Partial<VersionedPreferences>;
    };

export type SettingsImportParseOutcome =
  | { ok: true; data: ParsedSettingsImport; unknown: string[] }
  | { ok: false; error: 'wrong-format' };

export interface SettingsImportResult {
  applied: string[];
  rejected: string[];
}

function pickPreferencesByScope<T extends Partial<Preferences>>(
  snapshot: Readonly<Preferences>,
  predicate: (name: keyof Preferences) => boolean,
): T {
  return Object.fromEntries(
    PREFERENCE_NAMES.filter(predicate).map((name) => [name, snapshot[name]]),
  ) as T;
}

/** 匯出全域與 PoE 1 / PoE 2 所有設定（不含書籤、歷史等資料）。 */
export function createSettingsExport(
  snapshots: Readonly<Record<PoeVersion, Readonly<Preferences>>>,
  currentVersion: PoeVersion = 'poe1',
  now: Date = new Date(),
): SettingsExportV2 {
  return {
    format: SETTINGS_EXPORT_FORMAT,
    schemaVersion: SCHEMA_VERSION,
    exportedAt: now.toISOString(),
    global: pickPreferencesByScope<GlobalPreferences>(snapshots[currentVersion], (name) =>
      isGlobalPreference(name),
    ),
    poe1: pickPreferencesByScope<VersionedPreferences>(
      snapshots.poe1,
      (name) => !isGlobalPreference(name),
    ),
    poe2: pickPreferencesByScope<VersionedPreferences>(
      snapshots.poe2,
      (name) => !isGlobalPreference(name),
    ),
  };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function formatScopedName(name: string, prefix = ''): string {
  return prefix ? `${prefix}.${name}` : name;
}

function filterKnownEntries<T extends object>(
  source: Record<string, unknown>,
  accept: (name: string) => boolean,
  prefix = '',
): { picked: Partial<T>; unknown: string[] } {
  const entries = Object.entries(source);
  return {
    picked: Object.fromEntries(entries.filter(([name]) => accept(name))) as Partial<T>,
    unknown: entries
      .map(([name]) => name)
      .filter((name) => !accept(name))
      .map((name) => formatScopedName(name, prefix)),
  };
}

function parseScopedSection<T extends object>(
  raw: unknown,
  prefix: string,
  accept: (name: string) => boolean,
): { picked: Partial<T>; unknown: string[] } {
  return isPlainObject(raw)
    ? filterKnownEntries<T>(raw, accept, prefix)
    : { picked: {}, unknown: [] };
}

/** 解析匯入檔：支援 v2（全域＋PoE 1＋PoE 2）與舊版 v1（單一版本），值的合法性交給 Preferences 模組驗證。 */
export function parseSettingsImport(parsed: unknown): SettingsImportParseOutcome {
  if (!isPlainObject(parsed) || parsed.format !== SETTINGS_EXPORT_FORMAT) {
    return { ok: false, error: 'wrong-format' };
  }

  if (parsed.schemaVersion === 2) {
    const sections = ['global', 'poe1', 'poe2'] as const;
    const hasAnySection = sections.some((key) => parsed[key] !== undefined);
    const allPresentAreObjects = sections.every(
      (key) => parsed[key] === undefined || isPlainObject(parsed[key]),
    );
    if (!hasAnySection || !allPresentAreObjects) {
      return { ok: false, error: 'wrong-format' };
    }
    const isKnownGlobal = (name: string) =>
      PREFERENCE_NAME_SET.has(name) && isGlobalPreference(name);
    const isKnownVersioned = (name: string) =>
      PREFERENCE_NAME_SET.has(name) && !isGlobalPreference(name);
    const globalRes = parseScopedSection<GlobalPreferences>(parsed.global, 'global', isKnownGlobal);
    const poe1Res = parseScopedSection<VersionedPreferences>(parsed.poe1, 'poe1', isKnownVersioned);
    const poe2Res = parseScopedSection<VersionedPreferences>(parsed.poe2, 'poe2', isKnownVersioned);

    return {
      ok: true,
      data: {
        version: 2,
        global: globalRes.picked,
        poe1: poe1Res.picked,
        poe2: poe2Res.picked,
      },
      unknown: [...globalRes.unknown, ...poe1Res.unknown, ...poe2Res.unknown],
    };
  }

  if (
    (parsed.schemaVersion === undefined || parsed.schemaVersion === 1) &&
    isPlainObject(parsed.preferences)
  ) {
    const res = filterKnownEntries<Preferences>(parsed.preferences, (name) =>
      PREFERENCE_NAME_SET.has(name),
    );
    return {
      ok: true,
      data: {
        version: 1,
        preferences: res.picked,
      },
      unknown: res.unknown,
    };
  }

  return { ok: false, error: 'wrong-format' };
}

/**
 * 套用單一模組的設定變更。整批合法就一次寫入；有任何不合法的值時改為逐項寫入，
 * 讓合法的設定照樣生效，並回報被拒絕的名稱。寫入本身失敗（儲存空間無法使用）時丟出錯誤。
 */
export async function applySettingsImport(
  preferences: PreferencesModule,
  changes: Partial<Preferences>,
  prefix = '',
): Promise<SettingsImportResult> {
  const names = Object.keys(changes);
  if (names.length === 0) return { applied: [], rejected: [] };
  const batch = await preferences.update(changes);
  if (batch.ok)
    return { applied: names.map((name) => formatScopedName(name, prefix)), rejected: [] };
  if (batch.error.code === 'unavailable') throw new Error(batch.error.message);

  const results = [];
  for (const name of names) {
    const outcome = await preferences.update({
      [name]: changes[name as keyof Preferences],
    } as Partial<Preferences>);
    results.push({ name: formatScopedName(name, prefix), ok: outcome.ok });
  }
  return {
    applied: results.filter((result) => result.ok).map((result) => result.name),
    rejected: results.filter((result) => !result.ok).map((result) => result.name),
  };
}

/** 套用已解析的匯入資料（v2 同時寫入全域與 PoE 1 / PoE 2；v1 寫入當前版本）。 */
export async function applyParsedSettingsImport(
  modules: Readonly<Record<PoeVersion, PreferencesModule>>,
  data: ParsedSettingsImport,
  currentVersion: PoeVersion,
  /** 每寫完一個範圍就回報；後面的範圍寫入失敗時，前面已套用的仍算數 */
  onApplied: (result: SettingsImportResult) => void = () => undefined,
): Promise<SettingsImportResult> {
  const scopes =
    data.version === 1
      ? [{ module: modules[currentVersion], changes: data.preferences }]
      : [
          { module: modules[currentVersion], changes: data.global },
          { module: modules.poe1, changes: data.poe1, prefix: 'poe1' },
          { module: modules.poe2, changes: data.poe2, prefix: 'poe2' },
        ];
  const results: SettingsImportResult[] = [];
  for (const { module, changes, prefix } of scopes) {
    const result = await applySettingsImport(module, changes, prefix);
    onApplied(result);
    results.push(result);
  }
  return {
    applied: results.flatMap(({ applied }) => applied),
    rejected: results.flatMap(({ rejected }) => rejected),
  };
}

/** 全域設定與兩個遊戲版本的設定都恢復預設值；書籤、歷史等資料不受影響。 */
export async function resetSettingsToDefaults(
  modules: Readonly<Record<PoeVersion, PreferencesModule>>,
): Promise<PreferencesUpdateOutcome> {
  const first = await modules.poe1.update(getDefaultPreferences('poe1'));
  if (!first.ok) return first;
  return modules.poe2.update(getDefaultPreferences('poe2'));
}
