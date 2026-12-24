import { rpcFail } from '@/utils/cross-world-rpc';
import type { MainWorldBridge } from './bridge-bootstrap';
import { mainWorldSearchForm as form } from './main-world-search-form';

/** 詞綴選擇器讀寫官方詞綴群組的 RPC 入口 */
export function initStatFilterAdapter(bridge: MainWorldBridge) {
  const respond = (groupIndex: number) => {
    const filters = form.readStatGroup(groupIndex);
    return filters === undefined
      ? rpcFail('FORM_STATE_NOT_FOUND', 'FORM_STATE_NOT_FOUND')
      : { filters, groupIds: form.readStatGroupIds() };
  };

  const unsubRead = bridge.handle('stat-group.read', ({ groupIndex }) => respond(groupIndex));
  const unsubApply = bridge.handle('stat-group.apply', ({ groupIndex, ops }) => {
    form.applyStatFilterOps(groupIndex, ops);
    return respond(groupIndex);
  });

  return () => {
    unsubRead();
    unsubApply();
  };
}
