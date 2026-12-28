import { isRecord } from '../is-record';
import type { PoeVersion } from '../trade-context';
import {
  BACKUP_GAME_VERSIONS,
  runAllThenThrow,
  type CountReporter,
  type FullBackupCategory,
  type FullBackupCategoryId,
} from './types';

/** 兩個遊戲版本各存一份的類別：檔案內容是 `{ poe1, poe2 }` */
export function createVersionedCategory<Part>(options: {
  id: FullBackupCategoryId;
  read(version: PoeVersion): Promise<Part>;
  /** 該版本內容的筆數；結構不符時回傳 undefined */
  countOf(part: unknown, version: PoeVersion): number | undefined;
  merge(version: PoeVersion, part: unknown, report: CountReporter): Promise<void>;
}): FullBackupCategory {
  const { id, read, countOf, merge } = options;
  const inspect = (section: unknown) => {
    if (!isRecord(section)) return undefined;
    const present = BACKUP_GAME_VERSIONS.filter((version) => section[version] !== undefined);
    const counts = present.map((version) => countOf(section[version], version));
    if (counts.some((count) => count === undefined)) return undefined;
    return { count: counts.reduce<number>((total, count) => total + (count ?? 0), 0) };
  };
  const readAll = async () => ({ poe1: await read('poe1'), poe2: await read('poe2') });
  return {
    id,
    count: async () => inspect(await readAll())?.count,
    read: readAll,
    inspect,
    merge: (section, report) =>
      runAllThenThrow(
        BACKUP_GAME_VERSIONS.filter(
          (version) => isRecord(section) && section[version] !== undefined,
        ).map(
          (version) => () => merge(version, (section as Record<string, unknown>)[version], report),
        ),
      ),
  };
}

/** 內容就是一份陣列的類別（歷史、釘選物品、PoB 流派） */
export function createListCategory(options: {
  id: FullBackupCategoryId;
  read(version: PoeVersion): Promise<readonly unknown[]>;
  merge(version: PoeVersion, items: readonly unknown[], report: CountReporter): Promise<void>;
}): FullBackupCategory {
  return createVersionedCategory({
    id: options.id,
    read: options.read,
    countOf: (part) => (Array.isArray(part) ? part.length : undefined),
    merge: (version, part, report) => options.merge(version, part as unknown[], report),
  });
}
