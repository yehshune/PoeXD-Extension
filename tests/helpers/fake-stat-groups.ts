import type { MainWorldBridge } from '@/entrypoints/main-world/bridge-bootstrap';
import type { StatFilterOp, StatGroupFilterEntry } from '@/utils/stat-filter-rpc';
import { setupTestMainWorldBridge } from './main-world-bridge-harness';

let bindingSeq = 0;

export const statEntry = (
  statId: string,
  overrides: Partial<StatGroupFilterEntry> = {},
): StatGroupFilterEntry => ({
  statId,
  bindingId: `binding-${++bindingSeq}`,
  category: 'body-armour',
  modGroup: null,
  min: null,
  max: null,
  ...overrides,
});

const toBound = (value?: string) => (value ? Number(value) : null);

function applyOp(filters: StatGroupFilterEntry[], op: StatFilterOp): StatGroupFilterEntry[] {
  if (op.kind === 'remove') return filters.filter((entry) => entry.bindingId !== op.bindingId);
  const bounds = { min: toBound(op.min), max: toBound(op.max) };
  if (op.kind === 'update') {
    return filters.map((entry) =>
      entry.bindingId === op.bindingId ? { ...entry, ...bounds } : entry,
    );
  }
  const { statId, category, modGroup = null } = op;
  return [...filters, statEntry(statId, { category, modGroup, ...bounds })];
}

/**
 * 以記憶體內的群組代替官方表單，經由真正的跨 world RPC 回應詞綴選擇器。
 * `tagOnApply`：像官方表單寫入後重新標記一樣，給原本沒有 bindingId 的條件補上識別。
 */
export function installFakeStatGroups(
  initial: StatGroupFilterEntry[][] = [[]],
  { tagOnApply = false }: { tagOnApply?: boolean } = {},
) {
  let groups = initial;
  let groupIds = initial.map((_, index) => `group-${index}`);
  const bridge: MainWorldBridge = setupTestMainWorldBridge('fake-stat-groups');
  const read = (groupIndex: number) => ({ filters: groups[groupIndex] ?? null, groupIds });
  const stops = [
    bridge.handle('stat-group.read', ({ groupIndex }) => read(groupIndex)),
    bridge.handle('stat-group.apply', ({ groupIndex, ops }) => {
      groups = groups.map((filters, index) => {
        if (index !== groupIndex) return filters;
        const next = ops.reduce(applyOp, filters);
        return tagOnApply
          ? next.map((entry) =>
              entry.bindingId ? entry : { ...entry, bindingId: `binding-${++bindingSeq}` },
            )
          : next;
      });
      return read(groupIndex);
    }),
  ];
  return {
    group: (index = 0) => groups[index] ?? [],
    replace: (next: StatGroupFilterEntry[][]) => {
      groups = next;
    },
    removeGroup: (removed: number) => {
      groups = groups.filter((_, index) => index !== removed);
      groupIds = groupIds.filter((_, index) => index !== removed);
    },
    stop: () => stops.forEach((stop) => stop()),
  };
}
