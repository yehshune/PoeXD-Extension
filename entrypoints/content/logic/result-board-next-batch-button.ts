/**
 * 官方結果清單下方的「接續下一批」按鈕：官方「讀取更多」載完後會消失，在同一個位置接手。
 * 放在 `.resultset` 後面而不是裡面，不動官方 Vue 管理的節點。
 */
export const NEXT_BATCH_ROW_CLASS = 'poexd-next-batch';

export interface NextBatchButtonView {
  label: string;
  title: string;
  disabled: boolean;
  onClick: () => void;
}

// 顏色一律用 oklch()（主題契約不允許原始 hex 色碼）
export const NEXT_BATCH_STYLES = `
  .${NEXT_BATCH_ROW_CLASS} {
    display: flex;
    justify-content: center;
    /* 官方 .resultset 下方留 30px，往上收讓按鈕接在最後一列後面 */
    margin: -30px 0 30px;
    padding: 8px;
    background: oklch(0.145 0 0 / 0.8);
  }
  .${NEXT_BATCH_ROW_CLASS} > button {
    width: 60%;
    min-height: 32px;
    padding: 4px 12px;
    border: 1px solid oklch(0.34 0.018 78);
    border-radius: 0;
    background: oklch(0.245 0.006 250);
    color: oklch(0.92 0.03 82);
    font: inherit;
    cursor: pointer;
  }
  .${NEXT_BATCH_ROW_CLASS} > button:hover:not(:disabled) {
    background: oklch(0.3 0.01 250);
  }
  .${NEXT_BATCH_ROW_CLASS} > button:focus-visible {
    outline: 1px solid oklch(0.78 0.1 82);
    outline-offset: 1px;
  }
  .${NEXT_BATCH_ROW_CLASS} > button:disabled {
    opacity: 0.6;
    cursor: default;
  }
`;

export class NextBatchButtonController {
  private row: HTMLElement | undefined;
  private view: NextBatchButtonView | null = null;

  constructor(private readonly doc: Document) {}

  update(view: NextBatchButtonView | null): void {
    this.view = view;
    const resultset = view ? this.doc.querySelector('.resultset') : null;
    if (!view || !resultset) {
      this.row?.remove();
      return;
    }
    const row = (this.row ??= this.createRow());
    const button = row.firstElementChild as HTMLButtonElement;
    button.textContent = view.label;
    button.title = view.title;
    button.disabled = view.disabled;
    if (resultset.nextElementSibling !== row) resultset.after(row);
  }

  private createRow(): HTMLElement {
    const row = this.doc.createElement('div');
    row.className = NEXT_BATCH_ROW_CLASS;
    const button = this.doc.createElement('button');
    button.type = 'button';
    button.addEventListener('click', () => this.view?.onClick());
    row.append(button);
    return row;
  }
}
