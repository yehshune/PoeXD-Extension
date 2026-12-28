import { canonicalJson } from '../criteria-overlay';
import { isRecord } from '../is-record';
import {
  parseStatGroupTemplateTransfer,
  serializeStatGroupTemplates,
  STAT_GROUP_TEMPLATE_TRANSFER_FORMAT,
  type StatGroupTemplateEntry,
  type StatGroupTemplateStore,
} from '../stat-group-template-store';
import type { PoeVersion } from '../trade-context';
import type { FullBackupCategory } from './types';
import { createVersionedCategory } from './versioned-category';

const identityOf = ({ name, statGroups }: StatGroupTemplateEntry) =>
  canonicalJson([name, statGroups]);

function parseEntries(part: Record<string, unknown>, version: PoeVersion) {
  try {
    return parseStatGroupTemplateTransfer(JSON.stringify(part), version).entries;
  } catch {
    // 結構已在 inspect 確認過，會丟出錯誤只剩「沒有任何有效項目」
    return [];
  }
}

export function createTemplatesCategory(
  storeFor: (version: PoeVersion) => Pick<StatGroupTemplateStore, 'load' | 'addMany'>,
): FullBackupCategory {
  return createVersionedCategory<unknown>({
    id: 'statGroupTemplates',
    read: async (version) =>
      JSON.parse(serializeStatGroupTemplates(version, await storeFor(version).load())),
    countOf: (part, version) =>
      isRecord(part) &&
      part.format === STAT_GROUP_TEMPLATE_TRANSFER_FORMAT &&
      part.gameVersion === version &&
      Array.isArray(part.templates)
        ? part.templates.length
        : undefined,
    async merge(version, part, report) {
      const raw = part as Record<string, unknown> & { templates: unknown[] };
      const entries = parseEntries(raw, version);
      const store = storeFor(version);
      const seen = new Set((await store.load()).map(identityOf));
      const fresh = entries.filter((entry) => {
        const identity = identityOf(entry);
        if (seen.has(identity)) return false;
        seen.add(identity);
        return true;
      });
      if (fresh.length > 0) await store.addMany(fresh);
      report({
        added: fresh.length,
        duplicate: entries.length - fresh.length,
        invalid: raw.templates.length - entries.length,
      });
    },
  });
}
