import { expect, vi } from 'vitest';

import type { ConversationCollector, ExportMessage } from '../conversationCollector';
import type { ExportDictionaries } from '../exportLocale';
import type { ExportSite, ExportTurnReader, ExportTurnSession } from '../exportSite';

export const dict: ExportDictionaries = {
  en: {
    pm_export: 'Export now',
    export_toast_images_omitted: '{count} images stayed as links',
    export_error_generic: 'Export failed: {error}',
    export_dialog_warning: 'Nothing to export yet',
    export_read_history_unavailable: 'Could not read the full history; scroll up and retry',
    export_md_include_source_confirm: 'Keep search image links?',
    export_md_include_source_include: 'Include links',
    export_md_include_source_exclude: 'Leave out',
    pm_cancel: 'Cancel',
  },
};

/** Advance fake time until `condition` holds (runs stay in fake time end to end). */
export async function until(condition: () => boolean): Promise<void> {
  for (let elapsed = 0; elapsed < 5000 && !condition(); elapsed += 50) {
    await vi.advanceTimersByTimeAsync(50);
  }
  expect(condition()).toBe(true);
}

export async function settle(running: Promise<void>): Promise<void> {
  let done = false;
  void running.then(() => {
    done = true;
  });
  await until(() => done);
}

/** A host without lazy history whose messages and turns come from `page`. */
export function fakeSite(page: ConversationCollector): ExportSite {
  return {
    id: 'test',
    label: 'Test Chat',
    entryPoints: { kind: 'toolbar' },
    title: () => 'A conversation',
    page,
    turns: { scrollsWhileBuilding: false, ...pageReader(page) },
  };
}

function pageReader(page: ConversationCollector): ExportTurnReader {
  return {
    messages: () => page.collectSelectionMessages(),
    build: async (ids) => page.turnsForMessageIds(ids),
  };
}

export function preparedSession(
  page: ConversationCollector,
  release: () => void,
): ExportTurnSession {
  return { ...pageReader(page), release };
}

export function fakeCollector(messages: ExportMessage[]): ConversationCollector {
  return {
    collectChatPairs: () => [],
    collectSelectionMessages: () => messages,
    turnsForMessageIds: (ids) =>
      Array.from(ids, (id) => ({ user: `turn ${id}`, assistant: '', starred: false })),
    assistantMessageIdFor: () => null,
    topUserElement: () => null,
    conversationRoot: () => document.body,
    snapshotOpenCanvasDocs: vi.fn(),
    releaseCanvasDocs: vi.fn(),
  };
}

export function renderMessages(): ExportMessage[] {
  return ['1:u', '1:a'].map((messageId) => {
    const hostElement = document.createElement('div');
    document.body.appendChild(hostElement);
    return {
      messageId,
      role: messageId.endsWith(':u') ? 'user' : 'assistant',
      hostElement,
      text: messageId,
      starred: false,
    };
  });
}

export function selectionBar(): HTMLElement | null {
  return document.querySelector('[data-gv-export-select-bar="true"]');
}

export function waitForSelection(): Promise<void> {
  return until(() => selectionBar() !== null);
}

export function clickBarAction(action: string): void {
  const button = document.querySelector<HTMLButtonElement>(`[data-gv-export-action="${action}"]`);
  if (!button) throw new Error(`Missing export action ${action}`);
  button.click();
}
