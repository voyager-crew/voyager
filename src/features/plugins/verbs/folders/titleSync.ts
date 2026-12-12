import type { FolderCommands } from '@/features/folder/commands/folderCommands';
import type { FiledConversations } from '@/features/folder/sites/filings';
import type { Dispose, PluginScope } from '@/features/plugins/runtime/pluginScope';

import type { SidebarRows } from './types';

/** The filed conversations the sync reads, once the store has loaded. */
export type TitleSyncStore = FiledConversations & { readonly ready: boolean };

/** Allow a delayed host response, without matching an unrelated future edit. */
const RENAME_CONFIRM_MS = 5000;

type Rename = { id: string; stop: Dispose; active: () => boolean } & (
  | { field: HTMLElement }
  | { expected: string }
);

function editorTitle(field: HTMLElement): string {
  return (
    field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement
      ? field.value
      : (field.textContent ?? '')
  ).trim();
}

/** How the sync reads the site's rows and names their conversations. */
export interface TitleSyncSite {
  readonly rows: SidebarRows;
  /** A title the site shows before it names a conversation. */
  isPlaceholderTitle(title: string): boolean;
  /** The stored folder id of a row's bare id. */
  storedId(bareId: string): string;
}

/**
 * Gives filed conversations the titles the site's sidebar shows. Reads a row's
 * title only when the row is filed, and ignores the placeholder the site shows
 * before it names a new conversation. Stored URLs keep the route they were
 * filed under.
 *
 * A title is written only when this tab sees it change (or sees the row for the
 * first time). Another tab's save reloads the store here too; if this tab's
 * sidebar still shows an older cached title, writing it back would start a
 * write → reload → write loop between the two tabs.
 *
 * A reference that is new to this tab (an add, a move or an import) may carry an
 * older title than the row shows, so its conversation is reconciled once against
 * the row even when the row's text has not changed. A reload of unchanged data
 * adds no reference, so it replays nothing.
 */
export class SidebarTitleSync {
  /** The title this tab last read from each filed row, by bare id. */
  private readonly seen = new Map<string, string>();
  /** Filing keys from the last pass that read the store. */
  private known: ReadonlySet<string> = new Set();
  /** Bare ids with a new reference whose row has not been read since. */
  private readonly unreconciled = new Set<string>();

  private rename: Rename | null = null;

  constructor(
    private readonly store: TitleSyncStore,
    private readonly commands: FolderCommands,
    private readonly site: TitleSyncSite,
    private readonly scope: PluginScope,
  ) {}

  private clearRename(): void {
    void this.rename?.stop();
    this.rename = null;
  }

  get editor(): HTMLElement | null {
    return this.rename && 'field' in this.rename ? this.rename.field : null;
  }

  followRename(id: string, field: HTMLElement, active: () => boolean): void {
    this.clearRename();
    const stop = this.scope.on(
      field,
      'keydown',
      (event) => {
        if (event.key === 'Escape' && !event.isComposing) this.clearRename();
      },
      { capture: true },
    );
    this.rename = { id, field, active, stop };
  }

  /** Closing the editor and replacing the sidebar title can happen in different frames. */
  private awaitConfirmation(): void {
    const edit = this.rename;
    if (edit && !edit.active()) return this.clearRename();
    if (!edit || !('field' in edit) || edit.field.isConnected) return;
    const expected = editorTitle(edit.field);
    this.clearRename();
    if (!expected || expected === this.seen.get(edit.id)) return;
    const stop = this.scope.timer(() => this.clearRename(), RENAME_CONFIRM_MS);
    this.rename = { id: edit.id, expected, active: edit.active, stop };
  }

  sync(sidebar: HTMLElement | null): void {
    this.awaitConfirmation();
    const store = this.store;
    if (!sidebar || !store.ready) return;
    const filings = store.filings();
    for (const [key, id] of filings) if (!this.known.has(key)) this.unreconciled.add(id);
    this.known = new Set(filings.keys());
    const filed = new Set(filings.values());
    for (const id of this.unreconciled) if (!filed.has(id)) this.unreconciled.delete(id);
    if (this.rename && !filed.has(this.rename.id)) this.clearRename();
    if (filed.size === 0) return;
    const titles = new Map<string, string>();
    const read = new Set<string>();
    for (const row of this.site.rows.list(sidebar)) {
      if (!filed.has(row.id) || read.has(row.id)) continue;
      // Inline editors can echo each keystroke into the row before the user saves.
      const edit = this.rename?.id === row.id ? this.rename : null;
      if (edit && 'field' in edit) continue;
      read.add(row.id);
      const title = this.site.rows.title(row);
      if (!title || this.site.isPlaceholderTitle(title)) continue;
      const fresh = this.unreconciled.delete(row.id);
      const changed = this.seen.get(row.id) !== title;
      this.seen.set(row.id, title);
      if (changed && edit) {
        this.clearRename();
        if (title === edit.expected) {
          void this.commands.run({
            kind: 'restoreNativeTitle',
            conversationId: this.site.storedId(row.id),
            nativeTitle: title,
          });
          continue;
        }
      }
      if (!fresh && !changed) continue;
      titles.set(row.id, title);
    }
    if (titles.size === 0) return;
    const entries = [...titles].map(([id, title]) => ({
      conversationId: this.site.storedId(id),
      title,
    }));
    void this.commands.run({ kind: 'syncNativeTitles', entries });
  }
}
