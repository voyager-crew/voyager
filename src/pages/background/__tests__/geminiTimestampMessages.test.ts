import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TIMESTAMP_WRITE_MESSAGE } from '@/core/gemini/timestampMessages';
import { StorageKeys } from '@/core/types/common';
import { createMemoryStorage } from '@/tests/memoryStorage';

import { createGeminiTimestampHandler } from '../geminiTimestampMessages';

const key = StorageKeys.GV_MESSAGE_TIMESTAMPS;
const url = 'https://gemini.google.com/u/1/app/a';
const sender = { id: 'voyager', frameId: 0, tab: { url }, url };
const record = {
  kind: 'record',
  source: 'history',
  conversationId: 'gemini:conv:a:acct:x',
  turnId: 's-12345678',
  timestamp: 1000,
};
const message = { type: TIMESTAMP_WRITE_MESSAGE, payload: [record] };
let storage: ReturnType<typeof createMemoryStorage>;
let handle: ReturnType<typeof createGeminiTimestampHandler>;
beforeEach(() => {
  storage = createMemoryStorage();
  vi.stubGlobal('chrome', {
    ...chrome,
    storage: storage.api,
    runtime: { ...chrome.runtime, id: sender.id },
  });
  handle = createGeminiTimestampHandler();
});
afterEach(() => vi.unstubAllGlobals());

describe('Gemini timestamp writer', () => {
  it('merges independent tabs, protects the authoritative time and keeps legacy site records', async () => {
    storage.values.local.set(key, {
      version: 2,
      conversations: { 'chatgpt:conv:old': { turn: 5 } },
    });
    const second = { ...record, turnId: 's-22222222', timestamp: 2000 };
    const newer = { ...record, source: 'first-seen', timestamp: 3000 };
    const sibling = { ...record, conversationId: 'gemini:conv:a:acct:y', timestamp: 4000 };
    const results = await Promise.all(
      [record, second, newer, sibling].map((edit) =>
        handle({ ...message, payload: [edit] }, sender),
      ),
    );
    expect(results).toEqual(Array.from({ length: 4 }, () => ({ ok: true })));
    expect(storage.values.local.get(key)).toEqual({
      version: 2,
      conversations: {
        'chatgpt:conv:old': { turn: 5 },
        'gemini:conv:a:acct:x': { 's-12345678': 1000, 's-22222222': 2000 },
        'gemini:conv:a:acct:y': { 's-12345678': 4000 },
      },
    });
  });
  it('refuses an invalid batch in full, foreign frames, and cross-account draft moves', async () => {
    for (const invalid of [
      { ...record, conversationId: 'chatgpt:conv:a' },
      { ...record, timestamp: NaN },
      {
        kind: 'adopt',
        source: 'gemini:d:tab:t:acct:x',
        target: 'gemini:conv:a:acct:y',
        turnIds: ['s-12345678'],
      },
      null,
    ]) {
      expect(await handle({ ...message, payload: [record, invalid] }, sender)).toEqual({
        ok: false,
      });
    }
    for (const bad of [
      { ...sender, id: 'different' },
      { ...sender, frameId: 1 },
      { ...sender, url: 'https://chatgpt.com/' },
      { ...sender, tab: { url: 'https://chatgpt.com/' } },
    ]) {
      expect(await handle(message, bad)).toEqual({ ok: false });
    }
    expect(storage.values.local.has(key)).toBe(false);
  });
  it('keeps unknown versions untouched and recovers on the next valid write', async () => {
    const future = { version: 3, conversations: { a: 1 } };
    storage.values.local.set(key, future);
    expect(await handle(message, sender)).toEqual({ ok: false });
    expect(storage.values.local.get(key)).toEqual(future);
    storage.values.local.delete(key);
    expect(await handle(message, sender)).toEqual({ ok: true });
  });
});
