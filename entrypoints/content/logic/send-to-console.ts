import { resolveSingleEnqueueToast } from '@/components/sidebar/live-search-presentation';
import { dispatchPoeEvent, type PoeEventMap } from '@/utils/event-contracts';
import { enqueueLiveSearchConnections } from '@/utils/extension-protocol';
import { t } from '@/utils/i18n';
import { type PoeVersion } from '@/utils/trade-context';
import { stripLiveSuffix } from '@/utils/trade-search-identity';
import { loadTradeDictionaries } from '@/utils/trade-stat-dictionary';
import { decodeTradeSearchUrl, extractQueryMetadata } from '@/utils/trade-url-codec';
import { syncSearchFormToUrl } from './criteria-overlay-manager';

const SEND_TO_CONSOLE_TOAST_DURATION_MS = 3000;

export interface SendToConsolePorts {
  syncSearchFormToUrl: typeof syncSearchFormToUrl;
  decodeTradeSearchUrl: typeof decodeTradeSearchUrl;
  loadTradeDictionaries: typeof loadTradeDictionaries;
  extractQueryMetadata: typeof extractQueryMetadata;
  enqueueLiveSearchConnections: typeof enqueueLiveSearchConnections;
  dispatchToast: (detail: PoeEventMap['poexd-toast']) => void;
}

const defaultSendToConsolePorts: SendToConsolePorts = {
  syncSearchFormToUrl,
  decodeTradeSearchUrl,
  loadTradeDictionaries,
  extractQueryMetadata,
  enqueueLiveSearchConnections,
  dispatchToast: (detail) => dispatchPoeEvent('poexd-toast', detail),
};

export type CurrentSearchReadPorts = Pick<
  SendToConsolePorts,
  'syncSearchFormToUrl' | 'decodeTradeSearchUrl' | 'loadTradeDictionaries' | 'extractQueryMetadata'
>;

export type CurrentSearchRead =
  | { ok: true; url: string; name: string; usedFallbackUrl: boolean }
  | { ok: false; message: string };

/** 把搜尋表單同步成網址，並盡量從查詢條件推出建議名稱（推不出來時 name 為空字串） */
export async function readCurrentSearch(ports: CurrentSearchReadPorts): Promise<CurrentSearchRead> {
  let syncedUrl: string;
  let usedFallbackUrl = false;
  try {
    syncedUrl = await ports.syncSearchFormToUrl({
      onFallback: () => {
        usedFallbackUrl = true;
      },
    });
  } catch (syncErr) {
    return { ok: false, message: syncErr instanceof Error ? syncErr.message : String(syncErr) };
  }

  const url = stripLiveSuffix(syncedUrl).trim();
  if (!url) return { ok: false, message: t('injectedControls.cannotGetUrl') };

  let name = '';
  try {
    const decoded = await ports.decodeTradeSearchUrl(url);
    if (decoded) {
      await ports.loadTradeDictionaries(decoded.gameVersion);
      name =
        ports.extractQueryMetadata(decoded.query, decoded.gameVersion).suggestedName?.trim() || '';
    }
  } catch {
    // Best-effort name derivation
  }
  return { ok: true, url, name, usedFallbackUrl };
}

export async function sendCurrentSearchToConsole(
  version: PoeVersion,
  ports?: Partial<SendToConsolePorts>,
): Promise<void> {
  const resolvedPorts: SendToConsolePorts = {
    ...defaultSendToConsolePorts,
    ...ports,
  };

  const notify = (message: string, tone: PoeEventMap['poexd-toast']['tone']) => {
    resolvedPorts.dispatchToast({
      message,
      tone,
      durationMs: SEND_TO_CONSOLE_TOAST_DURATION_MS,
    });
  };

  try {
    const current = await readCurrentSearch(resolvedPorts);
    if (!current.ok) {
      notify(current.message, 'error');
      return;
    }
    const { url: cleanUrl, name: derivedName, usedFallbackUrl } = current;

    const displayLabel = derivedName || t('injectedControls.unnamedSearch');

    const res = await resolvedPorts.enqueueLiveSearchConnections(
      {
        gameVersion: version,
        items: [
          {
            url: cleanUrl,
            ...(derivedName ? { name: derivedName } : {}),
          },
        ],
      },
      { timeoutMessage: t('common.sendToConsoleFailed') },
    );

    const toast = resolveSingleEnqueueToast(res, displayLabel);
    const message =
      usedFallbackUrl && toast.tone !== 'error'
        ? `${toast.message}${t('formUrlSync.fallbackSuffix')}`
        : toast.message;
    notify(message, toast.tone);
  } catch (err) {
    notify(err instanceof Error ? err.message : t('common.sendToConsoleFailed'), 'error');
  }
}

export function cleanSendToConsoleButtons(): void {
  document.querySelectorAll<HTMLElement>('.poexd-send-to-console-btn').forEach((btn) => {
    btn.remove();
  });
}

export function updateSendToConsoleButtonsLocale(): void {
  document.querySelectorAll<HTMLElement>('.poexd-send-to-console-btn').forEach((btn) => {
    btn.title = t('injectedControls.sendToConsoleTitle');
    btn.textContent = t('injectedControls.sendToConsole');
  });
}

export interface SearchControlButtonSpec {
  className: string;
  dataAttribute: string;
  title: string;
  label: string;
  onClick: () => Promise<unknown>;
}

/** 在官方市集搜尋列（`.search-panel .controls`）加一顆按鈕；已存在就不重複加，執行中停用避免連點 */
export function injectSearchControlButton(spec: SearchControlButtonSpec): void {
  const controlsList = document.querySelectorAll<HTMLElement>('.search-panel .controls');
  controlsList.forEach((controlsEl) => {
    if (controlsEl.querySelector(`.${spec.className}`)) return;

    const targetContainer =
      controlsEl.querySelector<HTMLElement>('.controls-left') ||
      controlsEl.querySelector<HTMLElement>('.livesearch-btn')?.parentElement ||
      controlsEl.querySelector<HTMLElement>('.controls-center') ||
      controlsEl.querySelector<HTMLElement>('.search-btn')?.parentElement ||
      controlsEl;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `btn ${spec.className}`;
    btn.setAttribute(spec.dataAttribute, 'true');
    btn.title = spec.title;
    btn.textContent = spec.label;

    btn.addEventListener('click', async (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (btn.disabled) return;
      btn.disabled = true;

      try {
        await spec.onClick();
      } finally {
        btn.disabled = false;
      }
    });

    targetContainer.appendChild(btn);
  });
}

export function injectSendToConsoleButton(
  version: PoeVersion,
  ports?: Partial<SendToConsolePorts>,
): void {
  if (document.body?.getAttribute('data-poexd-page-role') === 'live-search-primary') {
    cleanSendToConsoleButtons();
    return;
  }

  injectSearchControlButton({
    className: 'poexd-send-to-console-btn',
    dataAttribute: 'data-poexd-send-to-console',
    title: t('injectedControls.sendToConsoleTitle'),
    label: t('injectedControls.sendToConsole'),
    onClick: () => sendCurrentSearchToConsole(version, ports),
  });
}
