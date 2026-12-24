// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { initHotkeysAndTildeListeners } from '@/entrypoints/content/logic/hotkeys';
import { listenPoeEvent } from '@/utils/event-contracts';
import type { PreferencesModule } from '@/utils/preferences';
import { DEFAULT_PREFERENCES, type Preferences } from '@/utils/preferences-contract';

const stops: (() => void)[] = [];

afterEach(() => {
  stops.splice(0).forEach((stop) => stop());
  document.body.innerHTML = '';
});

const listen = (prefs: Partial<Preferences>) => {
  const preferences = {
    read: () => ({ ...DEFAULT_PREFERENCES, ...prefs }),
  } as unknown as PreferencesModule;
  stops.push(initHotkeysAndTildeListeners(preferences));
  const toggleSidebar = vi.fn();
  stops.push(listenPoeEvent('poexd-toggle-sidebar', toggleSidebar));
  return { toggleSidebar };
};

const press = (init: KeyboardEventInit) => {
  const event = new KeyboardEvent('keydown', { cancelable: true, ...init });
  window.dispatchEvent(event);
  return event;
};

describe('page hotkeys', () => {
  it('shows or hides the sidebar on F2 by default, even while typing', () => {
    const { toggleSidebar } = listen({});
    expect(press({ key: 'F2' }).defaultPrevented).toBe(true);
    expect(toggleSidebar).toHaveBeenCalledTimes(1);

    document.body.innerHTML = '<input>';
    document.querySelector('input')!.focus();
    expect(press({ key: 'F2' }).defaultPrevented).toBe(true);
    expect(toggleSidebar).toHaveBeenCalledTimes(2);
  });

  it('runs a hotkey once while it is held down', () => {
    const { toggleSidebar } = listen({});
    press({ key: 'F2' });
    expect(press({ key: 'F2', repeat: true }).defaultPrevented).toBe(true);
    expect(toggleSidebar).toHaveBeenCalledTimes(1);
  });

  it('keeps F2 on the action the user already bound it to', () => {
    const { toggleSidebar } = listen({ hotkeyFocus: 'F2' });
    document.body.innerHTML = '<div class="search-left"><input></div>';
    press({ key: 'F2' });
    expect(document.activeElement).toBe(document.querySelector('.search-left input'));
    expect(toggleSidebar).not.toHaveBeenCalled();
  });

  it('shows or hides the sidebar on its hotkey, but not while typing a plain key', () => {
    const { toggleSidebar } = listen({ hotkeyToggleSidebar: 'Alt+s' });
    press({ key: 's', altKey: true });
    expect(toggleSidebar).toHaveBeenCalledTimes(1);

    const plain = listen({ hotkeyToggleSidebar: ']' });
    document.body.innerHTML = '<input>';
    document.querySelector('input')!.focus();
    press({ key: ']' });
    expect(plain.toggleSidebar).not.toHaveBeenCalled();
  });

  it('triggers a modifier hotkey even while typing in an input', () => {
    const { toggleSidebar } = listen({ hotkeyToggleSidebar: 'Alt+s' });
    document.body.innerHTML = '<input>';
    document.querySelector('input')!.focus();
    expect(press({ key: 's', altKey: true }).defaultPrevented).toBe(true);
    expect(toggleSidebar).toHaveBeenCalledTimes(1);
  });

  it('focuses the search input on hotkeyFocus, and ignores it when cleared', () => {
    listen({});
    document.body.innerHTML = '<div class="search-left"><input></div>';
    expect(press({ key: '/' }).defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(document.querySelector('.search-left input'));

    stops.splice(0).forEach((stop) => stop());
    (document.activeElement as HTMLElement)?.blur();

    listen({ hotkeyFocus: '' });
    expect(press({ key: '/' }).defaultPrevented).toBe(false);
    expect(document.activeElement).not.toBe(document.querySelector('.search-left input'));
  });

  it('does nothing when page hotkeys are off', () => {
    const off = listen({ enableHotkeys: false, hotkeyToggleSidebar: 'Alt+s' });
    document.body.innerHTML = '<div class="search-left"><input></div>';
    press({ key: '/' });
    press({ key: 's', altKey: true });
    expect(document.activeElement).not.toBe(document.querySelector('.search-left input'));
    expect(off.toggleSidebar).not.toHaveBeenCalled();
  });
});
