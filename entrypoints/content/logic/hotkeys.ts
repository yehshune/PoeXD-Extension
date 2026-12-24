import type { PreferencesModule } from '@/utils/preferences';
import type { HotkeyPreferenceKey } from '@/utils/preferences-contract';
import { dispatchPoeEvent } from '@/utils/event-contracts';
import { isInsideSmartSearchDropdown } from '@/utils/smart-search-dom';

function getActiveElementDeep(): Element | null {
  let activeElement = document.activeElement;
  while (activeElement?.shadowRoot?.activeElement) {
    activeElement = activeElement.shadowRoot.activeElement;
  }
  return activeElement;
}

interface HotkeyBinding {
  key: HotkeyPreferenceKey;
  run: () => void;
}

export function initHotkeysAndTildeListeners(preferences: PreferencesModule) {
  let isComposing = false;

  const bindings: readonly HotkeyBinding[] = [
    { key: 'hotkeyFocus', run: focusSearchInput },
    { key: 'hotkeyClear', run: clearAndFocusSearchInput },
    { key: 'hotkeyToggleSidebar', run: () => dispatchPoeEvent('poexd-toggle-sidebar') },
  ];

  const handleKeyDown = (event: KeyboardEvent) => {
    const current = preferences.read();
    const enableHotkeys = current.enableHotkeys;
    if (!enableHotkeys) return;

    const activeElement = getActiveElementDeep();
    const isTyping =
      activeElement &&
      (activeElement.tagName === 'INPUT' ||
        activeElement.tagName === 'TEXTAREA' ||
        activeElement.getAttribute('contenteditable') === 'true');
    const currentCombo = getEventCombo(event);
    // 帶修飾鍵的組合與功能鍵不會輸入文字，打字中也能觸發
    const isTextKey =
      !event.ctrlKey && !event.altKey && !event.metaKey && !/^F\d{1,2}$/.test(event.key);
    if (isTyping && isTextKey) return;

    if (!currentCombo) return;
    const binding = bindings.find(({ key }) => current[key] === currentCombo);
    if (!binding) return;
    event.preventDefault();
    // 按住不放只執行一次，避免側邊欄反覆開關
    if (!event.repeat) binding.run();
  };

  const handleCompositionStart = () => {
    isComposing = true;
  };
  const handleCompositionEnd = (event: Event) => {
    isComposing = false;
    const target = event.target as HTMLInputElement;
    if (!target?.classList.contains('multiselect__input')) return;
    setTimeout(() => {
      // 使用者可能已接著輸入下一個字：組字中改寫 value 會打斷輸入法，留下殘字（如注音）。
      // 交給下一次 compositionend 再補前綴。
      if (isComposing) return;
      applyTildePrefix(target, preferences);
    }, 50);
  };
  const handleInput = (event: Event) => {
    if (isComposing || (event as InputEvent).isComposing) return;
    const target = event.target as HTMLInputElement;
    if (!target?.classList.contains('multiselect__input')) return;
    applyTildePrefix(target, preferences);
  };

  window.addEventListener('keydown', handleKeyDown);
  document.addEventListener('compositionstart', handleCompositionStart);
  document.addEventListener('compositionend', handleCompositionEnd);
  document.addEventListener('input', handleInput);

  return () => {
    window.removeEventListener('keydown', handleKeyDown);
    document.removeEventListener('compositionstart', handleCompositionStart);
    document.removeEventListener('compositionend', handleCompositionEnd);
    document.removeEventListener('input', handleInput);
  };
}

function applyTildePrefix(target: HTMLInputElement, preferences: PreferencesModule) {
  // 已由 Smart Search 接管的下拉自行處理比對；補 `~` 會讓查詢退回官方語意（ADR-0024）
  if (isInsideSmartSearchDropdown(target)) return;
  const { enableSearchTilde, enableFilterTilde } = preferences.read();
  const placeholder = target.placeholder || '';
  const isSearchInput =
    placeholder.includes('搜尋') ||
    placeholder.toLowerCase().includes('search') ||
    target.closest('.search-left') !== null ||
    target.closest('.search-bar') !== null;
  const isFilterInput =
    placeholder.includes('過濾') ||
    placeholder.toLowerCase().includes('filter') ||
    target.closest('.filter-group-select') !== null ||
    target.closest('.filter-group-header') !== null;

  if ((isSearchInput && enableSearchTilde) || (isFilterInput && enableFilterTilde)) {
    if (target.value && !target.value.startsWith('~')) {
      target.value = `~${target.value}`;
      target.dispatchEvent(new Event('input', { bubbles: true }));
    }
  }
}

function getEventCombo(event: KeyboardEvent) {
  if (['Control', 'Shift', 'Alt', 'Meta'].includes(event.key)) return '';
  let combo = '';
  if (event.ctrlKey) combo += 'Ctrl+';
  if (event.altKey) combo += 'Alt+';
  if (event.shiftKey) combo += 'Shift+';
  const keyName = event.key === ' ' ? 'Space' : event.key === 'Escape' ? 'Esc' : event.key;
  return combo + keyName;
}

function focusSearchInput() {
  const input = document.querySelector('.search-left input') as HTMLInputElement | null;
  input?.focus();
  input?.select();
}

function clearAndFocusSearchInput() {
  (document.querySelector('.clear-btn') as HTMLButtonElement | null)?.click();
  const input = document.querySelector('.search-left input') as HTMLInputElement | null;
  if (input) {
    input.value = '';
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }
  setTimeout(focusSearchInput, 50);
}
