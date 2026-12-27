/** 以真實滾輪檢查聚焦中的數值欄位會不會被步進；頁面腳本派發的 wheel 事件不會觸發瀏覽器步進。 */
import type { Locator, Page } from '@playwright/test';

export interface WheelProbeOptions {
  selector: string;
  /** 捲動前填入的數值；結束後還原原值 */
  value: string;
  delta: number;
}

/** 等瀏覽器處理完滾輪與平滑捲動 */
const WHEEL_SETTLE_MS = 500;

function readField(field: Locator) {
  return field.evaluate((el: HTMLInputElement) => {
    let scroller = el.parentElement;
    while (scroller && scroller !== document.documentElement) {
      const isScrollable = /auto|scroll/.test(getComputedStyle(scroller).overflowY);
      if (isScrollable && scroller.scrollHeight > scroller.clientHeight) break;
      scroller = scroller.parentElement;
    }
    return {
      value: el.value,
      focused: el.matches(':focus'),
      scrollTop: Math.round((scroller ?? document.documentElement).scrollTop),
    };
  });
}

export async function probeWheel(page: Page, { selector, value, delta }: WheelProbeOptions) {
  const field = page.locator(selector).first();
  if ((await field.count()) === 0) throw new Error(`頁面上找不到「${selector}」`);
  const original = await field.inputValue();
  try {
    await field.fill(value);
    const point = await field.evaluate((el) => {
      el.scrollIntoView({ block: 'center' });
      const rect = el.getBoundingClientRect();
      return { x: rect.x + rect.width / 3, y: rect.y + rect.height / 2 };
    });
    await page.mouse.click(point.x, point.y);
    const before = await readField(field);
    await page.mouse.wheel(0, delta);
    await page.waitForTimeout(WHEEL_SETTLE_MS);
    return { before, after: await readField(field) };
  } finally {
    await field.fill(original);
    await field.blur();
  }
}
