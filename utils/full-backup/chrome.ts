/** 正式環境的完整備份：接上設定頁所在的 content script 能用的儲存與訊息用戶端 */
import { createChromeBookmarkClient } from '../bookmark-messaging';
import { callMarketAnalytics } from '../market-analytics/client';
import { createPinnedItemClient } from '../pinned-item-client';
import { createPobBuildStore } from '../pob-build-store';
import { parsePersistedRuneSelection } from '../poe2-normalizer/preset-storage';
import { getPreferences } from '../preferences';
import { createChromeRuneOverrideHost } from '../rune-override-runtime/chrome-host';
import { createChromeSearchRecordClient } from '../search-record-messaging';
import { createStatGroupTemplateStore } from '../stat-group-template-store';
import type { PoeVersion } from '../trade-context';
import { createFullBackup, type FullBackup } from './index';

export async function loadAllPreferences() {
  const [poe1, poe2] = await Promise.all([getPreferences('poe1'), getPreferences('poe2')]);
  if (!poe1.ok) throw new Error(poe1.error.message);
  if (!poe2.ok) throw new Error(poe2.error.message);
  return { poe1: poe1.value, poe2: poe2.value };
}

export function createChromeFullBackup(currentVersion: PoeVersion): FullBackup {
  const runeHost = createChromeRuneOverrideHost('poe2');
  return createFullBackup({
    currentVersion,
    loadPreferences: loadAllPreferences,
    runeOverride: {
      read: async () => parsePersistedRuneSelection(await runeHost.loadSelection()),
      apply: (selection) => runeHost.saveSelection(selection),
    },
    searchRecords: createChromeSearchRecordClient(),
    callMarketAnalytics,
    bookmarks: (version) => createChromeBookmarkClient(version),
    statGroupTemplates: (version) => createStatGroupTemplateStore({ version }),
    pinnedItems: (version) => createPinnedItemClient(version),
    pobBuilds: (version) => createPobBuildStore(version),
  });
}
