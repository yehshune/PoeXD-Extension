import { describe, expect, it } from 'vitest';
import {
  FOLDER_NEST_MAX_STEPS,
  getFolderNestIndent,
  getFolderOverflowPath,
} from '@/components/sidebar/bookmark-folder-depth';
import type { BookmarkGroup } from '@/components/sidebar/bookmark-types';

const folders: BookmarkGroup[] = [
  { id: 'l1', name: 'L1', order: 0 },
  { id: 'l2', name: 'L2', parentId: 'l1', order: 0 },
  { id: 'l3', name: 'L3', parentId: 'l2', order: 0 },
  { id: 'l4', name: 'L4', parentId: 'l3', order: 0 },
  { id: 'l5', name: 'L5', parentId: 'l4', order: 0 },
  { id: 'l6', name: 'L6', parentId: 'l5', order: 0 },
];

describe('bookmark folder depth presentation', () => {
  it('indents one small step per level and stops growing after the cap', () => {
    expect(getFolderNestIndent(0)).toBeUndefined();
    expect(getFolderNestIndent(-1)).toBeUndefined();
    expect(getFolderNestIndent(1)).toBe('var(--pxd-space-lg)');
    expect(getFolderNestIndent(2)).toBe('calc(var(--pxd-space-lg) * 2)');
    expect(getFolderNestIndent(FOLDER_NEST_MAX_STEPS)).toBe('calc(var(--pxd-space-lg) * 3)');
    expect(getFolderNestIndent(8)).toBe('calc(var(--pxd-space-lg) * 3)');
  });

  it('has no overflow path while the indent still shows the level', () => {
    expect(getFolderOverflowPath(folders, 'l1')).toEqual([]);
    expect(getFolderOverflowPath(folders, 'l4')).toEqual([]);
  });

  it('lists the ancestors that share the capped indent, outermost first', () => {
    expect(getFolderOverflowPath(folders, 'l5')).toEqual(['L4']);
    expect(getFolderOverflowPath(folders, 'l6')).toEqual(['L4', 'L5']);
  });

  it('ignores unknown folders and broken parent cycles', () => {
    expect(getFolderOverflowPath(folders, 'missing')).toEqual([]);
    const cyclic: BookmarkGroup[] = [
      { id: 'a', name: 'A', parentId: 'b', order: 0 },
      { id: 'b', name: 'B', parentId: 'a', order: 0 },
    ];
    expect(getFolderOverflowPath(cyclic, 'a')).toEqual([]);
  });
});
