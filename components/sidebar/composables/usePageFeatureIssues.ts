import { onScopeDispose, readonly, shallowRef } from 'vue';
import { pageFeatureHealth } from '@/utils/page-feature-health';

/** 目前暫停的頁內功能，隨官方頁面狀態更新 */
export function usePageFeatureIssues() {
  const issues = shallowRef(pageFeatureHealth.read());
  const stop = pageFeatureHealth.subscribe(() => {
    issues.value = pageFeatureHealth.read();
  });
  onScopeDispose(stop);
  return readonly(issues);
}
