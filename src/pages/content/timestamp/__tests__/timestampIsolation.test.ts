// @vitest-environment-options { "url": "https://gemini.google.com/u/1/app/abc" }
import { afterEach, describe, expect, it, vi } from 'vitest';

import { StorageKeys } from '@/core/types/common';

import { GeminiConversationActivity } from '../../folder/gemini/activity';
import { installExtension } from '../../timeline/__tests__/geminiTimelineExtension';
import { TimestampService } from '../TimestampService';
import { HistoryTimestampStore, historyTimestampStore } from '../historyTimestamps';
import { buildTimestampConversationId, timestampAccountSuffix } from '../messageTimestampIdentity';
import { getLocalMessageTimestamp } from '../messageTimestampLookup';

afterEach(() => {
  document.body.replaceChildren();
  history.replaceState({}, '', '/u/1/app/abc');
  vi.unstubAllGlobals();
});

describe('timestamp account boundaries', () => {
  it('keeps the two slot caches distinct with the same conversation and turn ids', async () => {
    const ext = installExtension();
    const one = buildTimestampConversationId(location.href);
    const two = buildTimestampConversationId(new URL('/u/2/app/abc', location.origin).href);
    expect(one).not.toBe(two);
    ext.seed('local', {
      [StorageKeys.GV_MESSAGE_TIMESTAMPS]: {
        version: 2,
        conversations: {
          [one]: { 's-aaaaaaaa': 100 },
          [two]: { 's-aaaaaaaa': 200 },
          'gemini:conv:abc': { 'u-0': 1, 'rt-missing': 2, 's-bbbbbbbb': 300 },
        },
      },
    });
    const service = new TimestampService();
    await service.initialize();
    expect(getLocalMessageTimestamp(service, one, ['s-aaaaaaaa'], '')).toBe(100);
    expect(getLocalMessageTimestamp(service, two, ['s-aaaaaaaa'], '')).toBe(200);
    expect(getLocalMessageTimestamp(service, two, ['s-bbbbbbbb'], '')).toBe(300);
    expect(getLocalMessageTimestamp(service, two, ['u-0', 'rt-missing'], '')).toBeNull();
  });
  it('uses only account controls, ignores React chat content and discards aliases after a switch', async () => {
    const ext = installExtension();
    const initial = timestampAccountSuffix();
    document.body.innerHTML =
      '<div data-chat-scrollport><article><span data-email="chat@example.org"></span></article></div><div data-test-id="conversation" aria-label="other@example.org"></div>';
    expect(timestampAccountSuffix()).toBe(initial);
    const account = document.createElement('button');
    account.setAttribute('data-email', 'one@example.org');
    document.body.append(account);
    const first = timestampAccountSuffix();
    expect(first).not.toBe(initial);
    expect(first).not.toContain('@');
    ext.seed('local', {
      [StorageKeys.GV_TURN_IDENTITY_CACHE + first]: {
        version: 1,
        conversations: { c_abc: { updatedAt: 5, turnIds: ['s-aaaaaaaa'] } },
      },
    });
    const historyStore = new HistoryTimestampStore();
    try {
      await historyStore.start();
      expect(historyStore.hasTurnIdentityMap('abc')).toBe(true);
      account.setAttribute('data-email', 'two@example.org');
      expect(timestampAccountSuffix()).not.toBe(first);
      await historyStore.refreshAccount();
      expect(historyStore.hasTurnIdentityMap('abc')).toBe(false);
      account.setAttribute('data-email', 'one@example.org');
      await historyStore.refreshAccount();
      expect(historyStore.hasTurnIdentityMap('abc')).toBe(true);
    } finally {
      historyStore.stop();
    }
  });
});

it.each(['/app/abc', '/u/1/app/abc'])(
  'never backfills folder activity from a retired account on %s',
  async (route) => {
    history.replaceState({}, '', route);
    const ext = installExtension();
    const key = buildTimestampConversationId(location.href);
    const account = document.createElement('button');
    account.dataset.email = 'one@example.org';
    document.body.append(account);
    const verified = buildTimestampConversationId(location.href);
    ext.seed('local', {
      [StorageKeys.GV_MESSAGE_TIMESTAMPS]: {
        version: 2,
        conversations: { [key]: { 'rt-old': 100 }, [verified]: { 'rt-active': 200 } },
      },
    });
    const apply = vi.fn();
    const activity = new GeminiConversationActivity({
      data: () => ({
        folders: [],
        folderContents: {
          saved: [{ conversationId: 'abc', url: location.href, title: 'test', addedAt: 1 }],
        },
      }),
      isActive: () => true,
      isConversationInFolders: () => true,
      apply,
    });
    try {
      await historyTimestampStore.start();
      await activity.start();
      expect(activity.knownLastTurnAt('abc')).toBe(200);
      account.remove();
      await historyTimestampStore.refreshAccount();
      expect(historyTimestampStore.storageAccount.canReadStored).toBe(false);
      activity.backfill();
      expect(apply).toHaveBeenLastCalledWith([{ conversationId: 'abc', lastTurnAt: 0 }]);
      expect(activity.knownLastTurnAt('abc')).toBeUndefined();
      document.body.append(account);
      await historyTimestampStore.refreshAccount();
      expect(activity.knownLastTurnAt('abc')).toBe(200);
    } finally {
      activity.stop();
      historyTimestampStore.stop();
    }
  },
);
