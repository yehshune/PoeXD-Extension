import { nextTick } from 'vue';
import {
  createChromeResultBoardWorkspaceHost,
  type ChromeResultBoardWorkspaceHostOptions,
} from '@/components/result-board/workspace/chrome-host';
import { createResultBoardWorkspace } from '@/components/result-board/workspace/workspace';
import {
  mountResultBoardQuickFilterHost,
  RESULT_BOARD_QUICK_FILTER_HOST_TAG,
  RESULT_BOARD_SELLER_STRIP_HOST_TAG,
  type ResultBoardQuickFilterHost,
} from '@/entrypoints/content/logic/result-board-quick-filter-host';
import type { ResultBoardRuntime } from '@/entrypoints/content/logic/result-board-runtime';
import { getPoeVersion } from '@/utils/trade-context';

/** 比照頁內功能清單：建立 Workspace、掛上官方頁面板，`dispose` 時依相反順序釋放 */
export function mountResultBoardPanels(
  runtime: ResultBoardRuntime,
  options: ChromeResultBoardWorkspaceHostOptions & { ctx?: unknown } = {},
): ResultBoardQuickFilterHost {
  const { ctx, ...sources } = options;
  const version = getPoeVersion();
  const workspace = createResultBoardWorkspace(
    createChromeResultBoardWorkspaceHost(runtime, version, sources),
    { version },
  );
  const host = mountResultBoardQuickFilterHost({ ctx, runtime, workspace });
  return {
    syncAppearance: host.syncAppearance,
    dispose() {
      host.dispose();
      workspace.dispose();
    },
  };
}

/** 等面板與官方結果列都更新完 */
export const flush = async () => {
  for (let i = 0; i < 4; i += 1) {
    await nextTick();
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
};

export function getOverlayShadow(): ShadowRoot {
  const host = document.querySelector(RESULT_BOARD_QUICK_FILTER_HOST_TAG);
  if (!host?.shadowRoot) throw new Error('Quick filter overlay shadow host not mounted');
  return host.shadowRoot;
}

export function getSellerStripShadow(): ShadowRoot {
  const host = document.querySelector(RESULT_BOARD_SELLER_STRIP_HOST_TAG);
  if (!host?.shadowRoot) throw new Error('Seller strip shadow host not mounted');
  return host.shadowRoot;
}
