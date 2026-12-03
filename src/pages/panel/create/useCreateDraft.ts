import { useCallback, useEffect, useRef, useState } from 'react';

import { logger } from '@/core/services/LoggerService';
import { StorageKeys } from '@/core/types/common';
import { isExtensionContextInvalidatedError } from '@/core/utils/extensionContext';
import type { PanelContext } from '@/features/panel/protocol';
import { MAX_PLUGIN_REQUEST_CHARS } from '@/features/plugins/local/authoringSites';

export const CREATE_DRAFT_SAVE_DELAY_MS = 300;

interface StoredCreateDraft {
  text: string;
  savedAt: number;
}

/**
 * Where the Create tab's unsent request lives on this device: one entry per
 * site, and per account slot on a site that has them (`/u/<index>/`).
 */
export function createDraftKey(context: Pick<PanelContext, 'siteId' | 'accountSlot'>): string {
  const scope =
    context.accountSlot === null ? context.siteId : `${context.siteId}:${context.accountSlot}`;
  return `${StorageKeys.PANEL_CREATE_DRAFT_PREFIX}${scope}`;
}

function parseDraft(value: unknown): string {
  if (typeof value !== 'object' || value === null) return '';
  const { text } = value as Partial<StoredCreateDraft>;
  return typeof text === 'string' ? text.slice(0, MAX_PLUGIN_REQUEST_CHARS) : '';
}

function reportStorageError(error: unknown): void {
  // A reloaded extension takes this page with it; nothing is left to save.
  if (isExtensionContextInvalidatedError(error)) return;
  logger.warn('Panel Create draft storage failed', { error });
}

async function readDraft(key: string): Promise<string> {
  try {
    const stored: Record<string, unknown> = await chrome.storage.local.get(key);
    return parseDraft(stored[key]);
  } catch (error) {
    reportStorageError(error);
    return '';
  }
}

/** Saves `text`, or removes the entry when nothing but whitespace is left. */
function writeDraft(key: string, text: string): void {
  try {
    const write =
      text.trim() === ''
        ? chrome.storage.local.remove(key)
        : chrome.storage.local.set({
            [key]: {
              text: text.slice(0, MAX_PLUGIN_REQUEST_CHARS),
              savedAt: Date.now(),
            } satisfies StoredCreateDraft,
          });
    void Promise.resolve(write).catch(reportStorageError);
  } catch (error) {
    reportStorageError(error);
  }
}

/**
 * The Create request's draft under `key` (null where nothing may be written):
 * `save` after each change (debounced; an emptied field is removed at once),
 * `flush` on blur, `clear` once the request is sent. The pending write also
 * goes out when the page hides, which is how the panel frame leaves when it
 * closes, so closing never waits on storage. `onRestore` gets the stored text
 * as `key` loads, unless the user has typed since; `restored` counts the
 * restores that brought text back.
 */
export function useCreateDraft(key: string | null, onRestore: (text: string) => void) {
  const pending = useRef<{ key: string; text: string } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const touched = useRef(false);
  const [restored, setRestored] = useState(0);
  const restore = useRef(onRestore);
  useEffect(() => {
    restore.current = onRestore;
  }, [onRestore]);

  const flush = useCallback((): void => {
    if (timer.current !== null) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    const next = pending.current;
    pending.current = null;
    if (next) writeDraft(next.key, next.text);
  }, []);

  const save = useCallback(
    (text: string): void => {
      if (!key) return;
      touched.current = true;
      pending.current = { key, text };
      if (timer.current !== null) clearTimeout(timer.current);
      timer.current = null;
      if (text.trim() === '') flush();
      else timer.current = setTimeout(flush, CREATE_DRAFT_SAVE_DELAY_MS);
    },
    [key, flush],
  );

  const clear = useCallback((): void => {
    if (!key) return;
    touched.current = true;
    pending.current = { key, text: '' };
    flush();
  }, [key, flush]);

  useEffect(() => {
    if (!key) return;
    let live = true;
    touched.current = false;
    void readDraft(key).then((text) => {
      if (!live || touched.current) return;
      restore.current(text);
      if (text !== '') setRestored((count) => count + 1);
    });
    return () => {
      live = false;
      // Another site or account, or the panel going away: the old scope keeps what was typed.
      flush();
    };
  }, [key, flush]);

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [flush]);

  return { save, flush, clear, restored };
}
