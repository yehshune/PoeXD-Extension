import {
  computed,
  getCurrentScope,
  nextTick,
  onScopeDispose,
  readonly,
  shallowRef,
  toValue,
  watch,
  type MaybeRefOrGetter,
} from 'vue';
import { watchEffectOnce } from './watch-effect-once';
import { getAffixSelectorPrewarmedRef } from '@/utils/affix-lexicon';
import { dispatchPoeEvent, listenPoeEvent } from '@/utils/event-contracts';
import type { TradePageRole } from '@/utils/live-search-contract';

export interface UseAffixModalHostOptions {
  pageRole: MaybeRefOrGetter<TradePageRole>;
  affixDemoMode: MaybeRefOrGetter<boolean>;
  isSharedDialogOpen: MaybeRefOrGetter<boolean>;
}

/** 焦點在官方頁面的輸入欄，或在浮動選單裡時，Escape 是給它們用的 */
function isEscapeForAnotherControl(event: KeyboardEvent): boolean {
  const target = event.composedPath()[0];
  if (!(target instanceof Element)) return false;
  if (target.closest('[role="menu"], [role="listbox"], [data-slot="popover-content"]')) return true;
  return (
    target.matches('input, textarea, select, [contenteditable]') &&
    !target.closest('[data-sidebar-dialog="affix"]')
  );
}

/**
 * 詞綴選擇器面板宿主狀態：管理開關、延遲掛載（預熱後單次觸發）與 Escape 鍵保護。
 * 面板開著時頁面仍可操作；只有對話框開啟時才鎖住頁面，並在關閉後還原卷軸。
 */
export function useAffixModalHost({
  pageRole,
  affixDemoMode,
  isSharedDialogOpen,
}: UseAffixModalHostOptions) {
  const isModalOpen = shallowRef(false);
  const targetGroupIndex = shallowRef(0);
  const isAffixPaneMounted = shallowRef(false);
  const isTypeDialogOpen = shallowRef(false);

  const openAffixModal = (groupIndex = 0) => {
    isAffixPaneMounted.value = true;
    targetGroupIndex.value = groupIndex;
    isModalOpen.value = true;
  };

  const closeModal = () => {
    isModalOpen.value = false;
  };

  /** 官方群組增減後跟著同一組走；那一組被刪除時關閉面板 */
  const handleTargetGroupChange = (groupIndex: number | null) => {
    if (toValue(affixDemoMode)) return;
    if (groupIndex === null) closeModal();
    else targetGroupIndex.value = groupIndex;
  };

  const setAffixDialogOpen = (open: boolean) => {
    if (open || toValue(affixDemoMode)) return;
    if (isModalOpen.value) {
      closeModal();
    }
  };

  const handleTypeDialogOpenChange = (isOpen: boolean) => {
    isTypeDialogOpen.value = isOpen;
  };

  // 詞綴選擇器很重：頁面初始載入時不掛載；等官方頁面載完並於閒置時預熱完字典，或使用者提前開啟時才掛載
  const affixSelectorPrewarmed = getAffixSelectorPrewarmedRef();
  const stopPrewarmWatch = watchEffectOnce(() => {
    if (isAffixPaneMounted.value) return true;
    if (toValue(pageRole) === 'normal' && affixSelectorPrewarmed.value) {
      isAffixPaneMounted.value = true;
      return true;
    }
    return false;
  });

  const removeCloseAffixModalListener = listenPoeEvent('poexd-close-affix-modal', () => {
    if (!toValue(affixDemoMode)) closeModal();
  });

  const removeOpenAffixModalListener = listenPoeEvent('poexd-open-affix-modal', (detail) => {
    if (toValue(affixDemoMode)) return;
    // 再按同一組的「詞綴表」就是關閉；按另一組只換目標群組
    if (isModalOpen.value && targetGroupIndex.value === detail.groupIndex) closeModal();
    else openAffixModal(detail.groupIndex);
  });

  // 類別選擇窗由 FilterPane 自己監聽；它還沒掛載時先掛載，再把事件補送給它
  const removeSelectTypeModalListener = listenPoeEvent('poexd-trigger-select-type-modal', () => {
    if (toValue(affixDemoMode) || isAffixPaneMounted.value) return;
    isAffixPaneMounted.value = true;
    void nextTick(() => dispatchPoeEvent('poexd-trigger-select-type-modal'));
  });

  const handleGlobalKeyDown = (e: KeyboardEvent) => {
    if (
      !toValue(affixDemoMode) &&
      e.key === 'Escape' &&
      !isEscapeForAnotherControl(e) &&
      isModalOpen.value &&
      !toValue(isSharedDialogOpen) &&
      !isTypeDialogOpen.value
    ) {
      closeModal();
    }
  };

  watch(isModalOpen, (newVal) => {
    if (typeof window === 'undefined') return;
    if (newVal) {
      window.addEventListener('keydown', handleGlobalKeyDown);
    } else {
      window.removeEventListener('keydown', handleGlobalKeyDown);
    }
  });

  watch(
    () => (isModalOpen.value ? targetGroupIndex.value : null),
    (groupIndex) =>
      dispatchPoeEvent('poexd-affix-panel-changed', groupIndex === null ? null : { groupIndex }),
  );

  // 記錄與還原原始 PoE 網站的卷軸位置，避免彈窗關閉後卷軸跳回頂部
  let savedHostScrollPosition: { x: number; y: number } | null = null;

  const getHostScrollPosition = () => {
    if (typeof window === 'undefined') return { x: 0, y: 0 };
    return {
      x:
        window.scrollX ??
        window.pageXOffset ??
        document.documentElement?.scrollLeft ??
        document.body?.scrollLeft ??
        0,
      y:
        window.scrollY ??
        window.pageYOffset ??
        document.documentElement?.scrollTop ??
        document.body?.scrollTop ??
        0,
    };
  };

  let scrollRestoreTimers: Array<ReturnType<typeof setTimeout>> = [];
  let scrollRestoreRafId: number | null = null;
  const clearScrollRestoreTimers = () => {
    if (scrollRestoreRafId !== null && typeof cancelAnimationFrame !== 'undefined') {
      cancelAnimationFrame(scrollRestoreRafId);
    }
    scrollRestoreRafId = null;
    scrollRestoreTimers.forEach((timer) => clearTimeout(timer));
    scrollRestoreTimers = [];
  };

  const restoreHostScrollPosition = (pos: { x: number; y: number }) => {
    if (typeof window === 'undefined') return;
    clearScrollRestoreTimers();

    const apply = () => {
      window.scrollTo({
        left: pos.x,
        top: pos.y,
        behavior: 'instant' as ScrollBehavior,
      });
      if (document.documentElement) {
        document.documentElement.scrollLeft = pos.x;
        document.documentElement.scrollTop = pos.y;
      }
      if (document.body) {
        document.body.scrollLeft = pos.x;
        document.body.scrollTop = pos.y;
      }
    };

    apply();
    if (typeof requestAnimationFrame !== 'undefined') {
      scrollRestoreRafId = requestAnimationFrame(() => {
        scrollRestoreRafId = null;
        apply();
      });
    }
    scrollRestoreTimers.push(setTimeout(apply, 0));
    scrollRestoreTimers.push(setTimeout(apply, 50));
    scrollRestoreTimers.push(setTimeout(apply, 150));
  };

  // 統一收斂會鎖住頁面的狀態（共用對話框、類別選擇窗、導覽示範）；詞綴選擇器面板本身不鎖頁面
  const isAnyModalActive = computed(
    () =>
      toValue(isSharedDialogOpen) ||
      isTypeDialogOpen.value ||
      (isModalOpen.value && toValue(affixDemoMode)),
  );

  watch(isAnyModalActive, (newVal, oldVal) => {
    if (newVal !== oldVal) {
      dispatchPoeEvent('poexd-modal-active-changed', newVal);

      if (newVal) {
        if (!savedHostScrollPosition) {
          savedHostScrollPosition = getHostScrollPosition();
        }
      } else if (savedHostScrollPosition) {
        const target = savedHostScrollPosition;
        savedHostScrollPosition = null;
        restoreHostScrollPosition(target);
      }
    }
  });

  if (getCurrentScope()) {
    onScopeDispose(() => {
      stopPrewarmWatch();
      clearScrollRestoreTimers();
      if (typeof window !== 'undefined') {
        window.removeEventListener('keydown', handleGlobalKeyDown);
      }
      removeCloseAffixModalListener();
      removeOpenAffixModalListener();
      removeSelectTypeModalListener();
    });
  }

  return {
    isModalOpen: readonly(isModalOpen),
    targetGroupIndex: readonly(targetGroupIndex),
    isAffixPaneMounted: readonly(isAffixPaneMounted),
    isTypeDialogOpen: readonly(isTypeDialogOpen),
    openAffixModal,
    closeModal,
    setAffixDialogOpen,
    handleTargetGroupChange,
    handleTypeDialogOpenChange,
  };
}
