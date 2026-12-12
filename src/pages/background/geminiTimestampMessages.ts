import { TIMESTAMP_WRITE_MESSAGE, parseTimestampEdits } from '@/core/gemini/timestampMessages';
import { writeTimestampEdits } from '@/core/gemini/timestampStore';
import { StorageFactory } from '@/core/services/StorageService';

import { getSenderPageUrl, isAllowedSyncContentSender } from './runtimeMessageRouting';

export function createGeminiTimestampHandler() {
  const storage = StorageFactory.create('local');
  return (message: unknown, sender: Parameters<typeof getSenderPageUrl>[0]) => {
    if (
      !message ||
      typeof message !== 'object' ||
      !('type' in message) ||
      message.type !== TIMESTAMP_WRITE_MESSAGE
    )
      return null;
    if (
      sender.id !== chrome.runtime.id ||
      !sender.tab ||
      (sender.frameId !== undefined && sender.frameId !== 0) ||
      !isAllowedSyncContentSender(getSenderPageUrl(sender), 'gemini') ||
      (sender.url !== undefined && !isAllowedSyncContentSender(sender.url, 'gemini'))
    )
      return Promise.resolve({ ok: false });
    const edits = 'payload' in message && parseTimestampEdits(message.payload);
    if (!edits) return Promise.resolve({ ok: false });
    return writeTimestampEdits(storage, edits).then(
      () => ({ ok: true }),
      () => ({ ok: false }),
    );
  };
}
