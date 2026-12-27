import {
  createChromeResultBoardWorkspaceHost,
  type ChromeResultBoardWorkspaceHostOptions,
} from '@/components/result-board/workspace/chrome-host';
import { createResultBoardWorkspace } from '@/components/result-board/workspace/workspace';
import {
  mountResultBoardQuickFilterHost,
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
