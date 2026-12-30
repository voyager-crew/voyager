/** @jsxImportSource preact */
import { type ComponentChildren, Fragment, render } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';

import { canCreateFolderUnder } from '@/features/folder/model/folderDepth';

import { FOLDER_COLORS, getFolderColor, isDarkMode } from '../folderColors';
import type { Folder } from '../types';
import { positionMenu } from './menuPosition';
import {
  type ConversationMenuState,
  type FolderMenuState,
  type TreeProps,
  cls,
  isFolderMenu,
  t,
} from './shared';
import { CHECK, LineIcon } from './treeIcons';

type MenuButtonProps = {
  labelKey: string;
  extraClass?: string;
  onClick: (e: MouseEvent) => void;
};

function MenuButton({ labelKey, extraClass, onClick }: MenuButtonProps) {
  const classes = extraClass ? `${cls('menu-item')} ${extraClass}` : cls('menu-item');
  return (
    <button type="button" role="menuitem" class={classes} onClick={onClick}>
      {t(labelKey)}
    </button>
  );
}

/**
 * A done action, such as adding a conversation the folder already holds: it
 * stays focusable so a screen reader announces it, and a press does nothing.
 */
function DoneMenuItem({ labelKey }: { labelKey: string }) {
  return (
    <button
      type="button"
      role="menuitem"
      aria-disabled="true"
      class={`${cls('menu-item')} ${cls('menu-item--done')}`}
      onClick={(e) => e.stopPropagation()}
    >
      <span class={cls('menu-item-label')}>{t(labelKey)}</span>
      <span class={cls('menu-item-check')}>
        <LineIcon node={CHECK} />
      </span>
    </button>
  );
}

const DANGER = cls('menu-item--danger');

/**
 * Right-click menu for one folder, or for a filed conversation (rename). The
 * folder menu's groups, each left out when it has nothing to offer: the open
 * and new conversation; rename, pin, subfolder and the site's own actions;
 * color; collapse all; delete.
 */
export function ContextMenu(tree: TreeProps) {
  const { contextMenu, data } = tree;
  if (!contextMenu) return null;
  if (!isFolderMenu(contextMenu)) return <ConversationMenu tree={tree} menu={contextMenu} />;
  const folder = data.folders.find((candidate) => candidate.id === contextMenu.folderId);
  if (!folder) return null;
  return <FolderMenu tree={tree} menu={contextMenu} folder={folder} />;
}

function ConversationMenu({ tree, menu }: { tree: TreeProps; menu: ConversationMenuState }) {
  const { actions, apply } = tree;
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => (ref.current ? positionMenu(ref.current, menu) : undefined), [menu]);
  return (
    <div
      ref={ref}
      class={cls('context-menu')}
      style={{ left: `${menu.x}px`, top: `${menu.y}px` }}
      role="menu"
    >
      <MenuButton
        labelKey="folder_rename"
        onClick={(e) => {
          e.stopPropagation();
          apply({ contextMenu: null }, () => actions.onRenameConversation?.(menu.conversation));
        }}
      />
    </div>
  );
}

type FolderMenuProps = { tree: TreeProps; menu: FolderMenuState; folder: Folder };

/** The groups in order, a divider between each two that are shown. */
function Groups({ groups }: { groups: ComponentChildren[][] }) {
  const shown = groups.filter((group) => group.length > 0);
  return (
    <>
      {shown.map((group, index) => (
        <Fragment key={index}>
          {index > 0 && <div class={cls('menu-divider')} />}
          {group}
        </Fragment>
      ))}
    </>
  );
}

function FolderMenu({ tree, menu: contextMenu, folder }: FolderMenuProps) {
  const { data, actions, apply, folderHeader } = tree;
  const confirmRemoval = actions.confirmFolderRemoval;
  const ref = useRef<HTMLDivElement>(null);
  // Opens at its anchor, then floats inside the viewport until it closes.
  useLayoutEffect(
    () => (ref.current ? positionMenu(ref.current, contextMenu) : undefined),
    [contextMenu],
  );

  const position = { left: `${contextMenu.x}px`, top: `${contextMenu.y}px` };

  const dark = isDarkMode();
  const activeColor = folder.color ?? 'default';
  const siteItems = actions.folderMenuItems?.(folder) ?? [];
  const siteButtons = (group: 'conversation' | undefined) =>
    siteItems
      .filter((item) => item.group === group)
      .map((item) => (
        <MenuButton
          key={item.labelKey}
          labelKey={item.labelKey}
          onClick={(e) => {
            e.stopPropagation();
            apply({ contextMenu: null }, item.run);
          }}
        />
      ));

  const conversationGroup: ComponentChildren[] = [];
  const addCurrent = actions.onAddCurrentConversation
    ? (actions.addCurrentConversationState?.(folder.id) ?? 'add')
    : 'unavailable';
  if (addCurrent === 'already') {
    conversationGroup.push(
      <DoneMenuItem key="add-current" labelKey="floatingPanelAlreadyInFolder" />,
    );
  } else if (addCurrent === 'add') {
    conversationGroup.push(
      <MenuButton
        key="add-current"
        labelKey="floatingPanelAddCurrentHere"
        onClick={(e) => {
          e.stopPropagation();
          apply({ contextMenu: null }, () => actions.onAddCurrentConversation?.(folder.id));
        }}
      />,
    );
  }
  conversationGroup.push(...siteButtons('conversation'));

  const folderGroup: ComponentChildren[] = [
    <MenuButton
      key="rename"
      labelKey="floatingPanelRenameFolder"
      onClick={(e) => {
        e.stopPropagation();
        apply({ contextMenu: null, inlineEditor: { mode: 'rename', folderId: folder.id } });
      }}
    />,
    <MenuButton
      key="pin"
      labelKey={folder.pinned ? 'floatingPanelUnpinFolder' : 'floatingPanelPinFolder'}
      onClick={(e) => {
        e.stopPropagation();
        apply({ contextMenu: null }, () => actions.onToggleFolderPinned?.(folder.id));
      }}
    />,
  ];
  if (canCreateFolderUnder(data, folder.id)) {
    folderGroup.push(
      <MenuButton
        key="subfolder"
        labelKey="floatingPanelCreateSubfolder"
        onClick={(e) => {
          e.stopPropagation();
          apply({
            expand: { folderId: folder.id, expanded: true },
            contextMenu: null,
            inlineEditor: { mode: 'create', parentId: folder.id },
          });
        }}
      />,
    );
  }
  folderGroup.push(...siteButtons(undefined));

  const colorGroup: ComponentChildren[] = actions.onSetFolderColor
    ? [
        <div key="color" class={cls('color-section')}>
          <div class={cls('color-title')}>{t('floatingPanelColor')}</div>
          <div class={cls('color-swatches')}>
            {FOLDER_COLORS.map((color) => (
              <button
                key={color.id}
                type="button"
                class={
                  activeColor === color.id
                    ? `${cls('color-swatch')} ${cls('color-swatch--active')}`
                    : cls('color-swatch')
                }
                style={{ backgroundColor: getFolderColor(color.id, dark) }}
                aria-label={t(color.nameKey)}
                title={t(color.nameKey)}
                onClick={(e) => {
                  e.stopPropagation();
                  apply({ contextMenu: null }, () =>
                    actions.onSetFolderColor?.(folder.id, color.id),
                  );
                }}
              />
            ))}
          </div>
        </div>,
      ]
    : [];

  const collapseGroup: ComponentChildren[] =
    !tree.site?.expandAll && data.folders.some(tree.isExpanded)
      ? [
          <MenuButton
            key="collapse-all"
            labelKey="folder_collapse_all"
            onClick={(e) => {
              e.stopPropagation();
              apply({ contextMenu: null, collapseAll: true });
            }}
          />,
        ]
      : [];

  const deleteGroup: ComponentChildren[] = confirmRemoval
    ? [
        <MenuButton
          key="delete"
          labelKey="floatingPanelDeleteFolder"
          extraClass={DANGER}
          onClick={(e) => {
            e.stopPropagation();
            // Not this item: a confirm closes once its anchor leaves the page, as the menu is about to.
            const anchor = folderHeader(folder.id);
            apply({ contextMenu: null }, () => {
              if (anchor) confirmRemoval(anchor, () => actions.onDeleteFolder?.(folder.id));
            });
          }}
        />,
      ]
    : [];

  return (
    <div ref={ref} class={cls('context-menu')} style={position} role="menu">
      <Groups groups={[conversationGroup, folderGroup, colorGroup, collapseGroup, deleteGroup]} />
    </div>
  );
}

/** Renders the folder menu into `container` on its own; `null` unmounts it. */
export function renderContextMenu(container: HTMLElement, tree: TreeProps | null): void {
  render(tree ? <ContextMenu {...tree} /> : null, container);
}
