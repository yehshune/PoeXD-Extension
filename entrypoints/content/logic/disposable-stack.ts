/** 內容腳本執行期的資源清理：依加入的相反順序執行，其中一個失敗不影響其他清理。 */
export interface DisposableStack {
  readonly isDisposed: boolean;
  add(cleanup: (() => void) | null | undefined): () => void;
  dispose(): void;
}

export function createDisposableStack(): DisposableStack {
  let disposed = false;
  const cleanups: (() => void)[] = [];

  return {
    get isDisposed() {
      return disposed;
    },
    add(cleanup) {
      if (!cleanup) return () => {};
      if (disposed) {
        cleanup();
        return () => {};
      }
      let active = true;
      const runOnce = () => {
        if (!active) return;
        active = false;
        cleanup();
      };
      cleanups.push(runOnce);
      return runOnce;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      const pending = cleanups.splice(0).reverse();
      for (const cleanup of pending) {
        try {
          cleanup();
        } catch (error) {
          console.error('[PoeXD] 清理失敗:', error);
        }
      }
    },
  };
}

/** 等待可取消的非同步步驟；期間被 dispose 或取消時回傳 false */
export function raceWithDispose(
  disposables: DisposableStack,
  subscribe: (onComplete: () => void, onCancel: () => void) => (() => void) | void,
): Promise<boolean> {
  if (disposables.isDisposed) return Promise.resolve(false);
  return new Promise<boolean>((resolve) => {
    let settled = false;
    const finish = (completed: boolean) => {
      if (settled) return;
      settled = true;
      resolve(completed);
    };
    const stop = subscribe(
      () => finish(true),
      () => finish(false),
    );
    disposables.add(() => {
      stop?.();
      finish(false);
    });
  });
}
