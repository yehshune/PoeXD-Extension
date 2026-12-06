// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import {
  defineComponent,
  h,
  inject,
  onMounted,
  onUnmounted,
  ref,
  watch,
  type InjectionKey,
} from 'vue';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  flushPromises,
  getTrackedVueResourceCount,
  mountVue,
  runInScope,
  selectRekaOption,
  withSetup,
} from './helpers/vue-test';

describe('Vue test helpers', () => {
  let leakedUnmountSpy = vi.fn();

  it('auto-unmounts components mounted via mountVue after each test', () => {
    leakedUnmountSpy = vi.fn();
    const Child = defineComponent({
      props: { label: { type: String, required: true } },
      setup(props) {
        onUnmounted(leakedUnmountSpy);
        return () => h('div', { 'data-test': 'mounted-label' }, props.label);
      },
    });

    const { container } = mountVue(Child, { props: { label: 'Hello' } });
    expect(container.querySelector('[data-test="mounted-label"]')?.textContent).toBe('Hello');
    expect(getTrackedVueResourceCount()).toBe(1);
    expect(leakedUnmountSpy).not.toHaveBeenCalled();
  });

  it('drains previous test mounted apps and DOM containers automatically', () => {
    expect(leakedUnmountSpy).toHaveBeenCalledTimes(1);
    expect(getTrackedVueResourceCount()).toBe(0);
    expect(document.body.querySelector('[data-test="mounted-label"]')).toBeNull();
  });

  it('supports withSetup with typed InjectionKey provides and lifecycle hooks', () => {
    const tokenKey: InjectionKey<string> = Symbol('token');
    const mounted = vi.fn();
    const unmounted = vi.fn();

    const { result, unmount } = withSetup(
      () => {
        const value = inject(tokenKey);
        onMounted(mounted);
        onUnmounted(unmounted);
        return { value };
      },
      { provide: [[tokenKey, 'injected-ok']] },
    );

    expect(result.value).toBe('injected-ok');
    expect(mounted).toHaveBeenCalledTimes(1);
    expect(unmounted).not.toHaveBeenCalled();

    unmount();
    expect(unmounted).toHaveBeenCalledTimes(1);
    expect(getTrackedVueResourceCount()).toBe(0);
  });

  it('disposes watchers registered inside runInScope automatically', async () => {
    const source = ref(0);
    const seen: number[] = [];

    const { stop } = runInScope(() => {
      watch(source, (v) => seen.push(v), { flush: 'sync' });
    });

    source.value = 1;
    expect(seen).toEqual([1]);

    stop();
    source.value = 2;
    expect(seen).toEqual([1]);
  });

  it('flushes promises deterministically under both real and fake timers', async () => {
    let resolved = false;
    Promise.resolve()
      .then(() => Promise.resolve())
      .then(() => {
        resolved = true;
      });
    await flushPromises();
    expect(resolved).toBe(true);

    vi.useFakeTimers();
    try {
      let fakeResolved = false;
      Promise.resolve()
        .then(() => Promise.resolve())
        .then(() => {
          fakeResolved = true;
        });
      await flushPromises();
      expect(fakeResolved).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('selects options from a Reka UI Select portal inside shadowPortal', async () => {
    const selected = ref('a');
    const Host = defineComponent({
      setup() {
        return () =>
          h(
            Select,
            {
              modelValue: selected.value,
              'onUpdate:modelValue': (v: unknown) => {
                selected.value = String(v);
              },
            },
            () => [
              h(SelectTrigger, null, () => h(SelectValue)),
              h(SelectContent, null, () => [
                h(SelectItem, { value: 'a' }, () => 'Alpha'),
                h(SelectItem, { value: 'b' }, () => 'Beta'),
              ]),
            ],
          );
      },
    });

    const { container, portalRoot } = mountVue(Host, { shadowPortal: true });
    await flushPromises();

    const trigger = container.querySelector<HTMLElement>('[data-slot="select-trigger"]')!;
    expect(trigger).not.toBeNull();
    await selectRekaOption(trigger, 'b', { portalRoot: portalRoot! });

    expect(selected.value).toBe('b');
  });
});
