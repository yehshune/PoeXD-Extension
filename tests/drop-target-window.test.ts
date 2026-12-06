// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDropTargetWindow } from '@/components/sidebar/composables/drop-target-window';

type Callback = (entries: Array<{ target: Element; isIntersecting: boolean }>) => void;

class FakeIntersectionObserver {
  static instances: FakeIntersectionObserver[] = [];
  readonly targets = new Set<Element>();
  constructor(
    readonly callback: Callback,
    readonly init: { root: Element | null; rootMargin: string },
  ) {
    FakeIntersectionObserver.instances.push(this);
  }
  observe(target: Element) {
    this.targets.add(target);
  }
  unobserve(target: Element) {
    this.targets.delete(target);
  }
  disconnect() {
    this.targets.clear();
  }
  report(target: Element, isIntersecting: boolean) {
    this.callback([{ target, isIntersecting }]);
  }
}

describe('createDropTargetWindow', () => {
  const original = globalThis.IntersectionObserver;

  beforeEach(() => {
    FakeIntersectionObserver.instances = [];
    (globalThis as { IntersectionObserver: unknown }).IntersectionObserver =
      FakeIntersectionObserver;
  });

  afterEach(() => {
    (globalThis as { IntersectionObserver: unknown }).IntersectionObserver = original;
  });

  it('treats elements as near until the observer reports otherwise, and notifies only on change', () => {
    const root = document.createElement('div');
    const row = document.createElement('div');
    const onChange = vi.fn();
    const window = createDropTargetWindow({ resolveRoot: () => root, onChange });

    window.observe(row);
    const [observer] = FakeIntersectionObserver.instances;
    expect(observer.init.root).toBe(root);
    expect(observer.init.rootMargin).toBe('600px 0px 600px 0px');
    expect(window.isNear(row)).toBe(true);

    observer.report(row, true);
    expect(onChange).not.toHaveBeenCalled();

    observer.report(row, false);
    expect(window.isNear(row)).toBe(false);
    expect(onChange).toHaveBeenLastCalledWith(row, false);

    observer.report(row, true);
    expect(window.isNear(row)).toBe(true);
    expect(onChange).toHaveBeenLastCalledWith(row, true);
    expect(onChange).toHaveBeenCalledTimes(2);
  });

  it('forgets far state on unobserve and stops observing after disconnect', () => {
    const row = document.createElement('div');
    const window = createDropTargetWindow({ resolveRoot: () => null, onChange: vi.fn() });

    window.observe(row);
    const [observer] = FakeIntersectionObserver.instances;
    observer.report(row, false);
    window.unobserve(row);
    expect(window.isNear(row)).toBe(true);
    expect(observer.targets.has(row)).toBe(false);

    window.observe(row);
    window.disconnect();
    expect(observer.targets.size).toBe(0);
  });

  it('re-observes tracked elements when the scroll root changes', () => {
    const rootA = document.createElement('div');
    const rootB = document.createElement('div');
    let root = rootA;
    const rowA = document.createElement('div');
    const rowB = document.createElement('div');
    const window = createDropTargetWindow({ resolveRoot: () => root, onChange: vi.fn() });

    window.observe(rowA);
    root = rootB;
    window.observe(rowB);

    const latest = FakeIntersectionObserver.instances.at(-1)!;
    expect(latest.init.root).toBe(rootB);
    expect([...latest.targets]).toEqual(expect.arrayContaining([rowA, rowB]));
  });

  it('keeps everything near when IntersectionObserver is unavailable', () => {
    (globalThis as { IntersectionObserver: unknown }).IntersectionObserver = undefined;
    const row = document.createElement('div');
    const window = createDropTargetWindow({ resolveRoot: () => null, onChange: vi.fn() });
    window.observe(row);
    expect(window.isNear(row)).toBe(true);
  });
});
