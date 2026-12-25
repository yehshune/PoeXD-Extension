import {
  computed,
  getCurrentInstance,
  getCurrentScope,
  onMounted,
  onScopeDispose,
  shallowRef,
  toValue,
  type MaybeRefOrGetter,
} from 'vue';
import { useDocumentVisibility } from '@vueuse/core';
import { watchEffectOnce } from './watch-effect-once';
import { getReleaseHighlights, MAX_RELEASE_HIGHLIGHTS } from '@/utils/release-highlights';
import {
  NO_ONBOARDING,
  createChromeOnboardingStore,
  dismissUpdate,
  finishWelcome,
  markExpandHintSeen,
  markMarketAnswered,
  type OnboardingState,
  type OnboardingStore,
} from '@/utils/onboarding';
import type { TradePageRole } from '@/utils/live-search-contract';
import type { PoeVersion } from '@/utils/trade-context';

export function formatVersionTag(version: string | undefined): string {
  if (!version) return '';
  return version.startsWith('v') ? version : `v${version}`;
}

export interface UseSidebarOnboardingOptions {
  pageRole: MaybeRefOrGetter<TradePageRole>;
  sidebarStateReady: MaybeRefOrGetter<boolean>;
  preferencesReady: MaybeRefOrGetter<boolean>;
  isCollapsed: MaybeRefOrGetter<boolean>;
  openSidebar: () => void;
  appVersion: string;
  gameVersion?: MaybeRefOrGetter<PoeVersion>;
  store?: OnboardingStore;
}

/**
 * 初次安裝引導與改版更新提示狀態：第一次自動打開側邊欄、首次使用卡片、改版通知，
 * 以及序列化的儲存寫入。
 */
export function useSidebarOnboarding({
  pageRole,
  sidebarStateReady,
  preferencesReady,
  isCollapsed,
  openSidebar,
  appVersion,
  gameVersion,
  store,
}: UseSidebarOnboardingOptions) {
  const onboardingStore = store ?? createChromeOnboardingStore();
  const onboarding = shallowRef<OnboardingState>(NO_ONBOARDING);
  let stopStoreSubscription: (() => void) | undefined;
  let disposed = false;

  const showWelcome = computed(
    () =>
      toValue(pageRole) === 'normal' && toValue(preferencesReady) && onboarding.value.tourPending,
  );
  const welcomeMarketAnswered = computed(() => onboarding.value.marketAnswered === true);

  const currentGameVersion = () => toValue(gameVersion);
  const updateNoticeVersion = computed(
    () => formatVersionTag(onboarding.value.lastSeenVersion) || appVersion,
  );
  const allUpdateHighlights = computed(() =>
    getReleaseHighlights(
      updateNoticeVersion.value,
      undefined,
      onboarding.value.highlightsSinceVersion,
    ),
  );
  // 依目前遊戲版本篩選；已在另一版本關閉過時只留本版本專屬項目
  const updateNoticeHighlights = computed(() => {
    const game = currentGameVersion();
    const onlyGameSpecific = Boolean(onboarding.value.updateDismissedOn && game);
    return allUpdateHighlights.value
      .filter(({ version }) =>
        onlyGameSpecific ? version === game : !version || !game || version === game,
      )
      .slice(0, MAX_RELEASE_HIGHLIGHTS);
  });
  const showUpdateNotice = computed(() => {
    if (
      toValue(pageRole) !== 'normal' ||
      onboarding.value.tourPending ||
      onboarding.value.updatePending !== true
    ) {
      return false;
    }
    // 沒有值得介紹的新功能（例如只修正錯誤的小版）就不跳提示
    return (
      updateNoticeHighlights.value.length > 0 &&
      (!onboarding.value.updateDismissedOn ||
        onboarding.value.updateDismissedOn !== currentGameVersion())
    );
  });

  // 依序寫入：store.update 是「讀取→修改→寫回」，同時送出的兩筆更新會互相蓋掉
  let onboardingWrite: Promise<unknown> = Promise.resolve();
  const updateOnboarding = (mutate: (state: OnboardingState) => OnboardingState) => {
    onboarding.value = mutate(onboarding.value);
    onboardingWrite = onboardingWrite
      .then(() => onboardingStore.update(mutate))
      .catch((error) => {
        console.error('[PoeXD Sidebar] 無法更新初次引導狀態:', error);
      });
  };

  const visibility = useDocumentVisibility();

  // 新安裝後第一次進市集時打開側邊欄，讓使用者看到首次使用卡片；之後收合或展開都由使用者決定。
  // 只在看得到的分頁打開：一次還原多個分頁時，其他分頁切過去才判斷，那時已由第一個分頁標記看過
  const stopAutoOpenWatch = watchEffectOnce(() => {
    if (
      toValue(pageRole) !== 'normal' ||
      !toValue(sidebarStateReady) ||
      visibility.value !== 'visible' ||
      !onboarding.value.expandHintPending
    ) {
      return false;
    }
    if (toValue(isCollapsed)) openSidebar();
    updateOnboarding(markExpandHintSeen);
    return true;
  });

  const dismissUpdateNotice = () => {
    const game = currentGameVersion();
    const otherVersionPending =
      game !== undefined &&
      allUpdateHighlights.value.some(
        (highlight) => highlight.version && highlight.version !== game,
      );
    updateOnboarding((state) => dismissUpdate(state, { dismissedOn: game, otherVersionPending }));
  };

  const hydrate = () => {
    if (disposed || stopStoreSubscription) return;
    stopStoreSubscription = onboardingStore.subscribe((state) => {
      if (!disposed) onboarding.value = state;
    });
    void onboardingStore
      .read()
      .then((state) => {
        if (!disposed) onboarding.value = state;
      })
      .catch((error) => console.error('[PoeXD Sidebar] 無法讀取初次引導狀態:', error));
  };

  if (getCurrentInstance()) {
    onMounted(hydrate);
  } else {
    hydrate();
  }

  if (getCurrentScope()) {
    onScopeDispose(() => {
      disposed = true;
      stopAutoOpenWatch();
      stopStoreSubscription?.();
      stopStoreSubscription = undefined;
    });
  }

  return {
    showWelcome,
    welcomeMarketAnswered,
    answerWelcomeMarket: () => updateOnboarding(markMarketAnswered),
    finishWelcome: () => updateOnboarding(finishWelcome),
    showUpdateNotice,
    updateNoticeVersion,
    updateNoticeHighlights,
    dismissUpdateNotice,
  };
}
