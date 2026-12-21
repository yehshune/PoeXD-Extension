// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { nextTick } from 'vue';
import BookmarkFolderNode from '@/components/sidebar/BookmarkFolderNode.vue';
import { BOOKMARK_PANE_CONTEXT_KEY } from '@/components/sidebar/bookmark-tree';
import { createBookmarkWorkspace } from '@/components/sidebar/bookmark-workspace';
import { createFakeBookmarkWorkspaceHost } from '@/components/sidebar/bookmark-workspace/fake-host';
import type { Bookmark, BookmarkGroup } from '@/components/sidebar/bookmark-types';
import { createFakeBookmarkModel } from './helpers/fake-bookmark-model';
import { flushPromises, mountVue } from './helpers/vue-test';

describe('Bookmark Workspace — editing', () => {
  const dummyGroup: BookmarkGroup = {
    id: 'group-1',
    name: 'Currency',
    order: 0,
  };

  const dummyBookmark: Bookmark = {
    id: 'bm-1',
    name: 'Exalted Orb',
    url: 'https://pathofexile.com/trade',
    groupId: 'group-1',
    searchRecordId: 'exalt',
    order: 0,
  };

  const setup = () => {
    const host = createFakeBookmarkWorkspaceHost();
    const model = createFakeBookmarkModel({
      groups: [dummyGroup],
      bookmarks: [dummyBookmark],
    });
    const workspace = createBookmarkWorkspace(host, { version: 'poe1', model });
    return { host, model, workspace };
  };

  it('starts group rename and closes activeGroupMenuId', () => {
    const { workspace } = setup();
    workspace.menus.setGroupMenuOpen('group-1', true);

    workspace.editing.startRenameGroup(dummyGroup);

    expect(workspace.menus.activeGroupMenuId.value).toBeNull();
    expect(workspace.editing.editingGroupId.value).toBe('group-1');
    expect(workspace.editing.editingGroupName.value).toBe('Currency');
  });

  it('saves group rename with trimmed non-empty name on success', async () => {
    const { model, workspace } = setup();

    workspace.editing.startRenameGroup(dummyGroup);
    workspace.editing.setEditingGroupName('  New Currency Name  ');

    await workspace.editing.saveRenameGroup();

    expect(model.intents).toEqual([
      {
        type: 'rename-group',
        groupId: 'group-1',
        name: 'New Currency Name',
      },
    ]);
    expect(workspace.editing.editingGroupId.value).toBeNull();
  });

  it('does not dispatch rename-group if name trims to empty string', async () => {
    const { model, workspace } = setup();

    workspace.editing.startRenameGroup(dummyGroup);
    workspace.editing.setEditingGroupName('   ');

    await workspace.editing.saveRenameGroup();

    expect(model.intents).toHaveLength(0);
    expect(workspace.editing.editingGroupId.value).toBeNull();
  });

  it('preserves editingGroupId if rename-group mutation fails', async () => {
    const { host, model, workspace } = setup();
    model.failWith('write rejected');

    workspace.editing.startRenameGroup(dummyGroup);
    workspace.editing.setEditingGroupName('Updated Name');

    await workspace.editing.saveRenameGroup();

    expect(model.intents).toHaveLength(1);
    expect(workspace.editing.editingGroupId.value).toBe('group-1');
    expect(host.state.alerts).toHaveLength(1);
  });

  it('starts bookmark rename and closes activeBookmarkMenuId', () => {
    const { workspace } = setup();
    workspace.menus.setBookmarkMenuOpen('bm-1', true);

    workspace.editing.startRenameBookmark(dummyBookmark);

    expect(workspace.menus.activeBookmarkMenuId.value).toBeNull();
    expect(workspace.editing.editingBookmarkId.value).toBe('bm-1');
    expect(workspace.editing.editingBookmarkName.value).toBe('Exalted Orb');
  });

  it('saves bookmark rename with trimmed non-empty name on success', async () => {
    const { model, workspace } = setup();

    workspace.editing.startRenameBookmark(dummyBookmark);
    workspace.editing.setEditingBookmarkName('  Divine Orb  ');

    await workspace.editing.saveRenameBookmark();

    expect(model.intents).toEqual([
      {
        type: 'rename-bookmark',
        bookmarkId: 'bm-1',
        name: 'Divine Orb',
      },
    ]);
    expect(workspace.editing.editingBookmarkId.value).toBeNull();
  });

  it('does not dispatch rename-bookmark if name trims to empty string', async () => {
    const { model, workspace } = setup();

    workspace.editing.startRenameBookmark(dummyBookmark);
    workspace.editing.setEditingBookmarkName('   ');

    await workspace.editing.saveRenameBookmark();

    expect(model.intents).toHaveLength(0);
    expect(workspace.editing.editingBookmarkId.value).toBeNull();
  });

  it('preserves editingBookmarkId if rename-bookmark mutation fails', async () => {
    const { host, model, workspace } = setup();
    model.failWith('write rejected');

    workspace.editing.startRenameBookmark(dummyBookmark);
    workspace.editing.setEditingBookmarkName('Updated Bookmark');

    await workspace.editing.saveRenameBookmark();

    expect(model.intents).toHaveLength(1);
    expect(workspace.editing.editingBookmarkId.value).toBe('bm-1');
    expect(host.state.alerts).toHaveLength(1);
  });

  it('does not dispatch rename-group or rename-bookmark when name is unchanged', async () => {
    const { model, workspace } = setup();

    workspace.editing.startRenameGroup(dummyGroup);
    workspace.editing.setEditingGroupName('  Currency  ');
    await workspace.editing.saveRenameGroup();
    expect(model.intents).toHaveLength(0);
    expect(workspace.editing.editingGroupId.value).toBeNull();

    workspace.editing.startRenameBookmark(dummyBookmark);
    workspace.editing.setEditingBookmarkName('  Exalted Orb  ');
    await workspace.editing.saveRenameBookmark();
    expect(model.intents).toHaveLength(0);
    expect(workspace.editing.editingBookmarkId.value).toBeNull();
  });

  it('does not dispatch rename-group or rename-bookmark if name exceeds BOOKMARK_NAME_MAX_LENGTH (200)', async () => {
    const { model, workspace } = setup();
    const tooLongName = 'X'.repeat(201);

    // Group rename with 201 chars
    workspace.editing.startRenameGroup(dummyGroup);
    workspace.editing.setEditingGroupName(tooLongName);
    await workspace.editing.saveRenameGroup();
    expect(model.intents).toHaveLength(0);
    expect(workspace.editing.editingGroupId.value).toBeNull();

    // Bookmark rename with 201 chars
    workspace.editing.startRenameBookmark(dummyBookmark);
    workspace.editing.setEditingBookmarkName(tooLongName);
    await workspace.editing.saveRenameBookmark();
    expect(model.intents).toHaveLength(0);
    expect(workspace.editing.editingBookmarkId.value).toBeNull();
  });

  it('focuses and selects the inline rename input immediately after adding a bookmark', async () => {
    const host = createFakeBookmarkWorkspaceHost({
      location: {
        url: 'https://www.pathofexile.com/trade/search/Settlers/xyz123',
        title: 'Mageblood Belt',
      },
      syncedUrl: 'https://www.pathofexile.com/trade/search/Settlers/xyz123',
    });
    const model = createFakeBookmarkModel({ groups: [dummyGroup], bookmarks: [] });
    const workspace = createBookmarkWorkspace(host, { version: 'poe1', model });

    const { container } = mountVue(BookmarkFolderNode, {
      props: { node: { folder: dummyGroup, depth: 0 } },
      provide: [
        [
          BOOKMARK_PANE_CONTEXT_KEY,
          {
            tree: workspace.tree,
            editing: workspace.editing,
            menus: workspace.menus,
            actions: workspace.actions,
            preview: workspace.preview,
          },
        ],
      ],
    });

    await workspace.actions.addBookmarkToGroup(dummyGroup.id);
    await nextTick();

    const input = container.querySelector<HTMLInputElement>('.bookmark-row-item input');
    expect(input).not.toBeNull();
    expect(input?.value).toBe('Mageblood Belt');
    expect(document.activeElement).toBe(input);
    expect(input?.selectionStart).toBe(0);
    expect(input?.selectionEnd).toBe('Mageblood Belt'.length);

    input!.value = 'Endgame Belt';
    input!.dispatchEvent(new Event('input', { bubbles: true }));
    await nextTick();
    input!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await flushPromises();

    expect(workspace.editing.editingBookmarkId.value).toBeNull();
    expect(container.querySelector('.bookmark-row-item input')).toBeNull();
    expect(container.querySelector('.bookmark-row-item a')?.textContent?.trim()).toBe(
      'Endgame Belt',
    );
  });
});
