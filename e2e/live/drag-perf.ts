/**
 * 以真實（trusted）滑鼠事件拖曳一個元素並量測拖曳期間的影格表現。
 * 合成的 PointerEvent 無法通過 @dnd-kit/dom 的 `setPointerCapture`，所以走 Playwright mouse（CDP Input）。
 * 預設結束時按 Escape 取消拖曳，不放下、不寫入資料；`commit: true` 才會放開滑鼠。
 */
import type { Page } from '@playwright/test';

export interface DragPerfOptions {
  readonly from: string;
  readonly to: string;
  readonly steps: number;
  readonly commit: boolean;
}

export interface DragPerfResult {
  readonly frames: number;
  readonly durationMs: number;
  readonly avgFrameMs: number;
  readonly p95FrameMs: number;
  readonly maxFrameMs: number;
  readonly framesOver20ms: number;
  readonly longAnimationFrames: number;
  readonly longAnimationFrameMaxMs: number;
  readonly longAnimationFrameBlockingMs: number;
  readonly dragActivated: boolean;
  /** 超過 20ms 的影格：t 為距量測開始的毫秒數 */
  readonly slowFrames: Array<{ t: number; ms: number }>;
  readonly ended: 'canceled' | 'dropped';
}

interface PageProbeResult {
  readonly deltas: number[];
  readonly stamps: number[];
  readonly loafs: Array<{ duration: number; blockingDuration: number }>;
  readonly dragActivated: boolean;
}

async function centerOf(page: Page, selector: string, scroll: boolean) {
  const target = page.locator(selector).first();
  if ((await target.count()) === 0) throw new Error(`頁面上找不到「${selector}」`);
  return target.evaluate((el, shouldScroll) => {
    if (shouldScroll) el.scrollIntoView({ block: 'center' });
    const rect = el.getBoundingClientRect();
    return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
  }, scroll);
}

function percentile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return 0;
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];
}

const round = (value: number) => Math.round(value * 10) / 10;

export async function measureDrag(page: Page, options: DragPerfOptions): Promise<DragPerfResult> {
  // 只捲動起點；終點若捲動會讓起點座標失效
  await centerOf(page, options.from, true);
  const end = await centerOf(page, options.to, false);
  const start = await centerOf(page, options.from, false);

  await page.evaluate(() => {
    const probe = {
      deltas: [] as number[],
      stamps: [] as number[],
      origin: performance.now(),
      loafs: [] as Array<{ duration: number; blockingDuration: number }>,
      dragActivated: false,
      running: true,
      observer: null as PerformanceObserver | null,
    };
    // 側欄在 open shadow DOM 內，預先收集 shadow root 以偵測 dnd-kit 是否真的進入拖曳
    const roots: ParentNode[] = [document];
    for (const el of document.querySelectorAll('body > *')) {
      if (el.shadowRoot) roots.push(el.shadowRoot);
    }
    let last = performance.now();
    const tick = (now: number) => {
      if (!probe.running) return;
      probe.deltas.push(now - last);
      probe.stamps.push(now - probe.origin);
      last = now;
      if (!probe.dragActivated && roots.some((r) => r.querySelector('[data-dnd-dragging]'))) {
        probe.dragActivated = true;
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame((now) => {
      last = now;
      requestAnimationFrame(tick);
    });
    try {
      probe.observer = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          const loaf = entry as PerformanceEntry & { blockingDuration?: number };
          probe.loafs.push({
            duration: loaf.duration,
            blockingDuration: loaf.blockingDuration ?? 0,
          });
        }
      });
      probe.observer.observe({ type: 'long-animation-frame', buffered: false });
    } catch {
      probe.observer = null;
    }
    (window as unknown as { __poexdDragProbe: typeof probe }).__poexdDragProbe = probe;
  });

  const startedAt = Date.now();
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  for (let i = 1; i <= options.steps; i += 1) {
    const t = i / options.steps;
    await page.mouse.move(start.x + (end.x - start.x) * t, start.y + (end.y - start.y) * t);
    await page.waitForTimeout(16);
  }
  if (options.commit) {
    await page.mouse.up();
  } else {
    await page.keyboard.press('Escape');
    await page.mouse.up();
  }
  await page.waitForTimeout(400);
  const durationMs = Date.now() - startedAt;

  const probe = await page.evaluate((): PageProbeResult => {
    const holder = window as unknown as {
      __poexdDragProbe?: PageProbeResult & {
        running: boolean;
        observer: PerformanceObserver | null;
      };
    };
    const current = holder.__poexdDragProbe;
    if (!current) return { deltas: [], stamps: [], loafs: [], dragActivated: false };
    current.running = false;
    current.observer?.disconnect();
    delete holder.__poexdDragProbe;
    return {
      deltas: current.deltas,
      stamps: current.stamps,
      loafs: current.loafs,
      dragActivated: current.dragActivated,
    };
  });

  const sorted = [...probe.deltas].sort((a, b) => a - b);
  const total = probe.deltas.reduce((sum, d) => sum + d, 0);
  return {
    frames: probe.deltas.length,
    durationMs,
    avgFrameMs: round(probe.deltas.length ? total / probe.deltas.length : 0),
    p95FrameMs: round(percentile(sorted, 0.95)),
    maxFrameMs: round(sorted.at(-1) ?? 0),
    framesOver20ms: probe.deltas.filter((d) => d > 20).length,
    longAnimationFrames: probe.loafs.length,
    longAnimationFrameMaxMs: round(Math.max(0, ...probe.loafs.map((l) => l.duration))),
    longAnimationFrameBlockingMs: round(
      probe.loafs.reduce((sum, l) => sum + l.blockingDuration, 0),
    ),
    dragActivated: probe.dragActivated,
    slowFrames: probe.deltas.flatMap((d, i) =>
      d > 20 ? [{ t: Math.round(probe.stamps[i]), ms: round(d) }] : [],
    ),
    ended: options.commit ? 'dropped' : 'canceled',
  };
}
