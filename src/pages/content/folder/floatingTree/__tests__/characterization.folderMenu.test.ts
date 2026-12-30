/**
 * The folder menu in each consumer of the shared tree: its groups in order,
 * a divider only between groups that have items, and the add-current item's
 * offered, done and missing states.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

import { data, mount, rootOf } from './interactionSetup';
import { CONSUMERS, destroyMountedTrees, mountConsumer } from './treeConsumers';
import {
  label,
  menuItem,
  menuItemLabels,
  menuItems,
  openMenu,
  press,
  treeDriver,
} from './treeDriver';
import { spyActions } from './treeFixtures';

vi.mock('webextension-polyfill', () => ({ default: chrome }));

afterEach(() => {
  destroyMountedTrees();
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

const DIVIDER = '—';
const COLORS = 'colors';

/** The open menu top to bottom: each item's label, the color row, and each divider. */
function menuLayout(): string[] {
  return Array.from(openMenu()?.children ?? []).map((child) => {
    if (child.className.endsWith('__menu-divider')) return DIVIDER;
    if (child.querySelector('[aria-label]') && !child.matches('button')) return COLORS;
    return child.textContent?.trim() ?? '';
  });
}

describe.each(CONSUMERS)('$name: the folder menu', ({ consumer }) => {
  it('lists its actions in order and runs each on the chosen folder, then closes', () => {
    const { view, actions } = mount(consumer);
    view.openMenuByRightClick('Beta');
    expect(menuLayout()).toEqual([
      label('floatingPanelAddCurrentHere'),
      DIVIDER,
      label('floatingPanelRenameFolder'),
      label('floatingPanelPinFolder'),
      label('floatingPanelCreateSubfolder'),
      DIVIDER,
      COLORS,
      DIVIDER,
      label('folder_collapse_all'),
      DIVIDER,
      label('floatingPanelDeleteFolder'),
    ]);
    const roles = menuItems()
      .filter((item) => item.textContent?.trim())
      .map((item) => item.getAttribute('role'));
    expect(new Set(roles)).toEqual(new Set(['menuitem']));

    menuItem(label('floatingPanelPinFolder')).click();
    expect(actions.onToggleFolderPinned.mock.calls).toEqual([['b']]);
    expect(openMenu()).toBeNull();

    view.openMenuByRightClick('Beta');
    menuItem(label('floatingPanelAddCurrentHere')).click();
    expect(actions.onAddCurrentConversation.mock.calls).toEqual([['b']]);

    view.openMenuByRightClick('Beta');
    const swatch = menuItems().find((item) => item.getAttribute('aria-label'))!;
    swatch.click();
    expect(actions.onSetFolderColor).toHaveBeenCalledTimes(1);
    expect(actions.onSetFolderColor.mock.calls[0][0]).toBe('b');
    expect(openMenu()).toBeNull();
  });

  it("puts a site's new-conversation item beside add-current, and its other items with the folder's", () => {
    const run = vi.fn();
    const { view } = mount(consumer, {
      folderMenuItems: () => [
        { labelKey: 'folder_new_chat_in_folder', run, group: 'conversation' },
        { labelKey: 'folderAsProject_setInstructions', run: () => {} },
      ],
    });
    view.openMenuByRightClick('Beta');
    expect(menuLayout()).toEqual([
      label('floatingPanelAddCurrentHere'),
      label('folder_new_chat_in_folder'),
      DIVIDER,
      label('floatingPanelRenameFolder'),
      label('floatingPanelPinFolder'),
      label('floatingPanelCreateSubfolder'),
      label('folderAsProject_setInstructions'),
      DIVIDER,
      COLORS,
      DIVIDER,
      label('folder_collapse_all'),
      DIVIDER,
      label('floatingPanelDeleteFolder'),
    ]);

    menuItem(label('folder_new_chat_in_folder')).click();
    expect(run).toHaveBeenCalledTimes(1);
    expect(openMenu()).toBeNull();
  });

  it('collapses every open folder, nested ones included, and offers it only while one is open', () => {
    const { view, actions, tree, stored } = mount(consumer);
    view.openMenuByRightClick('Beta');
    menuItem(label('folder_collapse_all')).click();
    expect(openMenu()).toBeNull();
    const toggled = actions.onToggleFolderExpanded.mock.calls.map(([id]) => id);
    expect(toggled.sort()).toEqual(['a', 'b', 'i']);

    for (const folder of stored.folders) folder.isExpanded = false;
    tree.update(stored);
    view.openMenuByRightClick('Beta');
    expect(menuItemLabels()).not.toContain(label('folder_collapse_all'));
  });

  it('leaves out a group the site has nothing for, with no divider of its own', () => {
    const {
      onSetFolderColor: _color,
      onAddCurrentConversation: _add,
      confirmFolderRemoval: _confirm,
      ...actions
    } = spyActions();
    const view = treeDriver(mountConsumer(consumer, data(rootOf(consumer)), actions));
    view.openMenuByRightClick('Beta');
    expect(menuLayout()).toEqual([
      label('floatingPanelRenameFolder'),
      label('floatingPanelPinFolder'),
      label('floatingPanelCreateSubfolder'),
      DIVIDER,
      label('folder_collapse_all'),
    ]);

    // Only the new conversation in the top group, and no color: one divider before Delete.
    const { onSetFolderColor: _c, onAddCurrentConversation: _a, ...rest } = spyActions();
    destroyMountedTrees();
    const second = treeDriver(
      mountConsumer(consumer, data(rootOf(consumer)), {
        ...rest,
        folderMenuItems: () => [
          { labelKey: 'folder_new_chat_in_folder', run: () => {}, group: 'conversation' },
        ],
      }),
    );
    second.openMenuByRightClick('Beta');
    expect(menuLayout()).toEqual([
      label('folder_new_chat_in_folder'),
      DIVIDER,
      label('floatingPanelRenameFolder'),
      label('floatingPanelPinFolder'),
      label('floatingPanelCreateSubfolder'),
      DIVIDER,
      label('folder_collapse_all'),
      DIVIDER,
      label('floatingPanelDeleteFolder'),
    ]);
  });

  it('shows add-current done, and inert, on a folder that holds the open conversation', () => {
    const { view, actions } = mount(consumer, {
      addCurrentConversationState: (folderId) => (folderId === 'b' ? 'already' : 'add'),
    });
    view.openMenuByRightClick('Beta');
    expect(menuLayout()[0]).toBe(label('floatingPanelAlreadyInFolder'));
    expect(menuItemLabels()).not.toContain(label('floatingPanelAddCurrentHere'));
    const done = menuItem(label('floatingPanelAlreadyInFolder'));
    expect(done.getAttribute('role')).toBe('menuitem');
    expect(done.getAttribute('aria-disabled')).toBe('true');
    expect(done.querySelector('svg')).not.toBeNull();

    done.click();
    expect(actions.onAddCurrentConversation).not.toHaveBeenCalled();
    expect(openMenu()).not.toBeNull();

    view.openMenuByRightClick('Alpha');
    menuItem(label('floatingPanelAddCurrentHere')).click();
    expect(actions.onAddCurrentConversation.mock.calls).toEqual([['a']]);
  });

  it('leaves add-current out, with its divider, while no conversation is open', () => {
    const { view } = mount(consumer, { addCurrentConversationState: () => 'unavailable' });
    view.openMenuByRightClick('Beta');
    expect(menuLayout()[0]).toBe(label('floatingPanelRenameFolder'));
  });

  it('offers Unpin on a pinned folder, and no color without a color callback', () => {
    const { onSetFolderColor: _color, ...actions } = spyActions();
    const pinned = data(rootOf(consumer));
    pinned.folders.find((f) => f.id === 'b')!.pinned = true;
    const view = treeDriver(mountConsumer(consumer, pinned, actions));

    view.openMenuByRightClick('Beta');
    expect(menuItemLabels()).toContain(label('floatingPanelUnpinFolder'));
    expect(menuItems().filter((item) => !item.textContent?.trim())).toEqual([]);
  });

  it('makes every menu action a focusable button, in order, for Tab', () => {
    const { view } = mount(consumer);
    view.openMenuByRightClick('Beta');
    const items = menuItems();
    expect(items.length).toBeGreaterThan(0);
    for (const item of items) {
      expect(item.tagName).toBe('BUTTON');
      expect(item.tabIndex).toBeGreaterThanOrEqual(0);
      expect((item as HTMLButtonElement).disabled).toBe(false);
    }
  });

  it('closes on a press outside, and stays open for a press elsewhere in the tree or menu', () => {
    const { view } = mount(consumer);
    view.openMenuByRightClick('Beta');

    press(openMenu()!);
    expect(openMenu()).not.toBeNull();
    press(view.folderRow('Alpha').parentElement!);
    expect(openMenu()).not.toBeNull();

    const outside = document.createElement('button');
    document.body.appendChild(outside);
    press(outside);
    expect(openMenu()).toBeNull();
  });

  it('shows one menu at a time, for the folder last asked', () => {
    const { view, actions } = mount(consumer);
    view.openMenuByRightClick('Alpha');
    view.openMenuByRightClick('Beta');
    menuItem(label('floatingPanelPinFolder')).click();
    expect(actions.onToggleFolderPinned.mock.calls).toEqual([['b']]);
  });

  it('closes when the host pushes data without its folder', () => {
    const { tree, view, stored } = mount(consumer);
    view.openMenuByRightClick('Beta');
    tree.update({
      ...structuredClone(stored),
      folders: stored.folders.filter((f) => f.id !== 'b'),
    });
    expect(openMenu()).toBeNull();
  });
});
