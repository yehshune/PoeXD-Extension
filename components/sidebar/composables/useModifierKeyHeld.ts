import { onMounted, onUnmounted, ref, watch, type Ref } from 'vue';

const isAltKey = (event: KeyboardEvent) => event.key === 'Alt' || event.key === 'AltGraph';

/**
 * 是否按住 Alt／AltGraph 鍵。只在 `active` 為 true 且元件已掛載時監聽全域按鍵；
 * 視窗失焦或分頁隱藏時視為放開，避免卡在按住狀態。
 */
export function useModifierKeyHeld(active: () => boolean): Readonly<Ref<boolean>> {
  const held = ref(false);
  let attached = false;
  let mounted = false;

  const handleKeyDown = (event: KeyboardEvent) => {
    if (isAltKey(event)) held.value = true;
  };
  const handleKeyUp = (event: KeyboardEvent) => {
    if (isAltKey(event)) held.value = false;
  };
  const release = () => {
    held.value = false;
  };

  const attach = () => {
    if (attached) return;
    attached = true;
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', release);
    document.addEventListener('visibilitychange', release);
  };

  const detach = () => {
    if (!attached) return;
    attached = false;
    window.removeEventListener('keydown', handleKeyDown);
    window.removeEventListener('keyup', handleKeyUp);
    window.removeEventListener('blur', release);
    document.removeEventListener('visibilitychange', release);
    held.value = false;
  };

  watch(active, (isActive) => {
    if (!mounted) return;
    if (isActive) attach();
    else detach();
  });

  onMounted(() => {
    mounted = true;
    if (active()) attach();
  });
  onUnmounted(() => {
    mounted = false;
    detach();
  });

  return held;
}
