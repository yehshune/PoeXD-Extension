import { afterEach, beforeEach } from 'vitest';
import { dispatchPoeEvent, listenPoeEvent } from '@/utils/event-contracts';

/** 模擬官方表單已選好「道具分類」：詞綴選擇器詢問時回報該類別 */
export function useOfficialCategory(type: string): void {
  let stop = () => {};
  beforeEach(() => {
    stop = listenPoeEvent('poexd-request-official-category', () =>
      dispatchPoeEvent('poexd-equipment-type-changed', { type }),
    );
  });
  afterEach(() => stop());
}
