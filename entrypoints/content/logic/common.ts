import { type PoeVersion } from '@/utils/trade-context';
import { restoreOfficialClasses } from '@/utils/official-class-compat';
import { initialPageLoadSignal } from '@/utils/initial-page-load-signal';
import { createFeatureGuard } from '@/utils/page-feature-health';
import { registerTierSlotRefresher } from '@/utils/tier-slot-registry';
import { syncPageThemeBridge, cleanupPageThemeBridge } from '@/lib/theme/page-theme-bridge';
import { createTierDomainService } from './tier-domain-service';
import { createActiveFiltersBar, type ActiveFiltersBarController } from './active-filters-bar';
import { createFilterDragDrop } from './filter-drag-drop';
import { createInjectedControls } from './injected-controls';
import { createFilterObserver } from './filter-observer';
import { installFilterTitles } from './filter-titles';
import {
  cleanSendToConsoleButtons,
  injectSendToConsoleButton,
  updateSendToConsoleButtonsLocale,
} from './send-to-console';
import { createTierSlotController } from './tier-slot-controller';
import {
  cleanStatGroupTemplateSlots,
  injectStatGroupTemplateSlots,
} from './stat-group-template-slots';

export interface FilterDomEnhancements {
  readonly activeFiltersBar: ActiveFiltersBarController;
  initialize(): void;
  cleanup(): void;
  setEditorEnabled(enabled: boolean): void;
  setTierHelperEnabled(enabled: boolean): void;
  setAffixSelectorEnabled(enabled: boolean): void;
  setSendToConsoleEnabled(enabled: boolean): void;
  updatePureBackgroundClass(enable: boolean): void;
  refreshAffixDisplayLocale(): void;
}

export function createFilterDomEnhancements(version: PoeVersion): FilterDomEnhancements {
  let generation = 0;
  let initialized = false;
  let editorEnabled = true;
  let tierHelperEnabled = true;
  let affixSelectorEnabled = true;
  let sendToConsoleEnabled = true;
  let unregisterRefresher: (() => void) | undefined;
  let uninstallFilterTitles: (() => void) | undefined;

  const isCurrentGeneration = (gen: number): boolean => gen === generation;

  const tierDomainService = createTierDomainService(version);
  const activeFiltersBar = createActiveFiltersBar();
  const filterDragDrop = createFilterDragDrop();
  const injectedControls = createInjectedControls({ version });
  const tierSlotController = createTierSlotController({
    version,
    tierDomainService,
    isCurrentGeneration,
    getCurrentGeneration: () => generation,
  });

  const guard = createFeatureGuard();
  const syncAffixButtons = () =>
    guard.run('filter-affix-button', () => injectedControls.injectFilterGroupButtons(), {
      cleanup: () => injectedControls.cleanFilterGroupButtons(),
    });
  const syncSendToConsole = () =>
    guard.run('send-to-console', () => injectSendToConsoleButton(version), {
      cleanup: cleanSendToConsoleButtons,
    });
  let tierSyncDeferred = false;
  /**
   * 階級標籤要用完整詞綴字典（數 MB）。官方首屏載完前先不同步，免得開頁就載字典跟官方搶主執行緒；
   * 首屏載完後以當時的 generation 補做一次。
   */
  const syncTierSlots = (gen: number) => {
    if (!initialPageLoadSignal.isLoaded()) {
      if (tierSyncDeferred) return;
      tierSyncDeferred = true;
      void initialPageLoadSignal.wait().then(() => {
        tierSyncDeferred = false;
        if (initialized && editorEnabled && tierHelperEnabled) syncTierSlots(generation);
      });
      return;
    }
    void guard.runAsync('filter-tier', () => tierSlotController.sync(gen), {
      cleanup: () => tierSlotController.clear(),
    });
  };

  const filterObserver = createFilterObserver({
    isCurrentGeneration,
    onRefresh: (gen: number) => {
      restoreOfficialClasses();
      if (affixSelectorEnabled) {
        syncAffixButtons();
      }
      if (sendToConsoleEnabled) {
        syncSendToConsole();
      }
      if (tierHelperEnabled) {
        syncTierSlots(gen);
      }
      guard.run('filter-reorder', () => filterDragDrop.sync(), {
        cleanup: () => filterDragDrop.cleanup(),
      });
      guard.run('filter-active-bar', () => activeFiltersBar.sync(), {
        cleanup: () => activeFiltersBar.cleanup(),
      });
      guard.run('stat-group-button', injectStatGroupTemplateSlots, {
        cleanup: cleanStatGroupTemplateSlots,
      });
    },
  });

  const reset = (): void => {
    filterObserver.stop();
    tierSlotController.clear();
    injectedControls.cleanFilterGroupButtons();
    cleanSendToConsoleButtons();
    filterDragDrop.cleanup();
    activeFiltersBar.cleanup();
    cleanStatGroupTemplateSlots();
  };

  return {
    activeFiltersBar,
    initialize(): void {
      if (initialized) return;
      initialized = true;

      injectedControls.injectCustomStyles();
      syncPageThemeBridge();
      uninstallFilterTitles = guard.install('filter-titles', () => installFilterTitles());

      unregisterRefresher = registerTierSlotRefresher((slotKey) =>
        tierSlotController.refreshSlot(slotKey),
      );

      if (editorEnabled) {
        filterObserver.start(generation);
      }
    },

    cleanup(): void {
      if (!initialized) return;
      initialized = false;
      generation += 1;

      reset();

      if (unregisterRefresher) {
        unregisterRefresher();
        unregisterRefresher = undefined;
      }

      uninstallFilterTitles?.();
      uninstallFilterTitles = undefined;
      tierDomainService.reset();
      cleanupPageThemeBridge();
    },

    setEditorEnabled(enabled: boolean): void {
      if (enabled === editorEnabled) return;
      editorEnabled = enabled;
      generation += 1;

      reset();

      if (enabled && initialized) {
        filterObserver.start(generation);
      }
    },

    setTierHelperEnabled(enabled: boolean): void {
      if (enabled === tierHelperEnabled) return;
      tierHelperEnabled = enabled;
      if (!enabled) {
        tierSlotController.clear();
      } else if (initialized && editorEnabled) {
        syncTierSlots(generation);
      }
    },

    setAffixSelectorEnabled(enabled: boolean): void {
      if (enabled === affixSelectorEnabled) return;
      affixSelectorEnabled = enabled;
      if (!enabled) {
        injectedControls.cleanFilterGroupButtons();
      } else if (initialized && editorEnabled) {
        syncAffixButtons();
      }
    },

    setSendToConsoleEnabled(enabled: boolean): void {
      if (enabled === sendToConsoleEnabled) return;
      sendToConsoleEnabled = enabled;
      if (!enabled) {
        cleanSendToConsoleButtons();
      } else if (initialized && editorEnabled) {
        syncSendToConsole();
      }
    },

    updatePureBackgroundClass(enable: boolean): void {
      injectedControls.updatePureBackgroundClass(enable);
    },

    refreshAffixDisplayLocale(): void {
      injectedControls.updateInjectedControlsLocale();
      updateSendToConsoleButtonsLocale();
      activeFiltersBar.refreshLocale();
      if (initialized && editorEnabled && tierHelperEnabled) {
        syncTierSlots(generation);
      }
    },
  };
}
