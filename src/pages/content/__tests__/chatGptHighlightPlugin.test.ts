// @vitest-environment-options { "url": "https://chatgpt.com/c/chat-one" }
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { chatGptAccountKey } from '@/core/chatgpt/accountScope';
import { highlightAnnotationService } from '@/core/services/HighlightAnnotationService';
import { HIGHLIGHT_STORAGE_NAMESPACE, type HighlightRecordV1 } from '@/core/types/highlight';
import { PluginScope } from '@/features/plugins/runtime/pluginScope';
import { BuiltinPluginSource } from '@/features/plugins/sources/BuiltinPluginSource';
import { DEFAULT_ENABLED_PLUGIN_IDS } from '@/features/plugins/storage/pluginDefaults';
import { timelineAnnotations } from '@/features/timeline/timelineAnnotations';

import { handleHighlightRuntimeMessage } from '../../background/highlightMessages';
import { selectText } from '../highlight/__tests__/fixtures';
import { activateChatGptHighlight } from '../highlight/chatgptPluginHandler';
import { type LifecycleHarness, installLifecycleHarness } from './lifecycleHarness';

const toasts = vi.hoisted(() => ({ show: vi.fn(), destroy: vi.fn() }));
vi.mock('webextension-polyfill', () => ({ default: chrome }));
vi.mock('@/core/ui/toast/toaster', () => ({ createToaster: () => toasts }));
vi.mock('@/utils/i18n', () => ({
  getTranslationSync: (key: string) => key,
  onCachedLanguageChange: () => () => {},
}));
// The real background router and store; only the storage API is a fixture.
vi.mock('@/core/services/HighlightAnnotationService', async (original) => {
  const actual = await original<typeof import('@/core/services/HighlightAnnotationService')>();
  return {
    ...actual,
    highlightAnnotationService: new actual.HighlightAnnotationService({
      storage: {
        get: async (keys) =>
          chrome.storage.local.get(keys === null || typeof keys === 'string' ? keys : [...keys]),
        set: async (items) => {
          await chrome.storage.local.set(items);
        },
        remove: async (keys) => {
          await chrome.storage.local.remove(typeof keys === 'string' ? keys : [...keys]);
        },
      },
    }),
  };
});

const PERSONAL = ['user-1', 'personal'] as const;
const TEAM = ['user-1', 'team'] as const;
const MARK = '.gv-highlight-mark';
const RECT = { top: 200, bottom: 220, left: 100, right: 220, width: 120, height: 20 };
let harness: LifecycleHarness;
let scope: PluginScope | null;

function signIn(ids: readonly [string, string] | null): void {
  const root = document.documentElement;
  ['data-theme-user-id', 'data-theme-account-id'].forEach((name, index) => {
    if (ids) root.setAttribute(name, ids[index]);
    else root.removeAttribute(name);
  });
}

function turnHtml(key: string, reply: string, chat = 'chat-one', state = 'complete'): string {
  return `<section data-turn-key="${key}" data-talvt-turn-state="${state}">
    <div data-user-message-bubble>Question ${key}</div>
    <div data-chatgpt-selection-conversation-id="${chat}"
      data-chatgpt-selection-message-id="reply-${key}"><p>${reply}</p></div>
  </section>`;
}

function showChat(...turns: string[]): void {
  document.body.innerHTML = `<main>${turns.join('')}</main>`;
}

const replyText = (key: string): HTMLElement =>
  document.querySelector<HTMLElement>(`[data-chatgpt-selection-message-id="reply-${key}"] p`)!;
const markTexts = (): (string | null)[] =>
  Array.from(document.querySelectorAll(MARK), (mark) => mark.textContent);
const annotationKeys = (): string[] =>
  [...harness.storage.local.keys()].filter((key) =>
    key.startsWith(`${HIGHLIGHT_STORAGE_NAMESPACE}:`),
  );
const highlightButton = (): HTMLButtonElement | null =>
  document.querySelector('.gv-highlight-action:not(.gv-hidden)');

const realTurn = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));
const digest = crypto.subtle.digest.bind(crypto.subtle);
let hashing = 0;

/** Storage settles between fake timers. Hashing runs on another thread, so a busy machine is waited for. */
async function settle(): Promise<void> {
  for (let round = 0; round < 6; round++) {
    await vi.advanceTimersByTimeAsync(60);
    do await realTurn();
    while (hashing > 0);
  }
}

async function start(): Promise<void> {
  scope = new PluginScope();
  activateChatGptHighlight(scope);
  await settle();
}

async function select(key: string, text: string): Promise<void> {
  const selection = window.getSelection()!;
  selection.removeAllRanges();
  selection.addRange(selectText(replyText(key), text));
  document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  await settle();
}

async function highlight(key: string, text: string): Promise<void> {
  await select(key, text);
  highlightButton()!.click();
  await settle();
}

async function stored(ids: readonly string[]): Promise<HighlightRecordV1[]> {
  return highlightAnnotationService.getAll({
    platform: 'chatgpt',
    accountHash: await chatGptAccountKey(ids),
  });
}

function goTo(path: string): void {
  history.pushState(null, '', path);
  window.dispatchEvent(new PopStateEvent('popstate'));
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  harness = installLifecycleHarness();
  hashing = 0;
  vi.spyOn(crypto.subtle, 'digest').mockImplementation(async (...args) => {
    hashing++;
    try {
      return await digest(...args);
    } finally {
      hashing--;
    }
  });
  toasts.show.mockClear();
  history.replaceState(null, '', '/c/chat-one');
  signIn(PERSONAL);
  showChat(turnHtml('a', 'Alpha target Omega'), turnHtml('b', 'Second reply text'));
  Range.prototype.getBoundingClientRect = () => RECT as DOMRect;
  Range.prototype.getClientRects = () => [RECT] as unknown as DOMRectList;
  chrome.tabs.query = vi.fn(async () => []) as unknown as typeof chrome.tabs.query;
  chrome.runtime.sendMessage = vi.fn(
    (message: unknown, respond: (response: unknown) => void): void => {
      void handleHighlightRuntimeMessage(JSON.parse(JSON.stringify(message)), {
        id: 'test-extension-id',
        tab: { id: 1, url: location.href } as chrome.tabs.Tab,
      })!.then(respond);
    },
  ) as unknown as typeof chrome.runtime.sendMessage;
});

afterEach(async () => {
  await scope?.dispose();
  scope = null;
  harness.restore();
  vi.restoreAllMocks();
  signIn(null);
  document.body.replaceChildren();
  vi.useRealTimers();
});

describe('voyager.chatgpt-highlight', () => {
  it('is listed for ChatGPT only and is off until switched on', async () => {
    const manifests = await new BuiltinPluginSource().list();
    const plugin = manifests.find(({ id }) => id === 'voyager.chatgpt-highlight');
    expect(plugin?.matches).toEqual(['https://chatgpt.com/*', 'https://chat.openai.com/*']);
    expect(DEFAULT_ENABLED_PLUGIN_IDS).not.toContain('voyager.chatgpt-highlight');
  });

  it('saves under the anonymous account key and links to the chat it came from', async () => {
    history.replaceState(null, '', '/c/chat-one?model=gpt-6');
    await start();
    await highlight('a', 'target');
    expect(markTexts()).toEqual(['target']);
    const [record] = await stored(PERSONAL);
    expect(record).toMatchObject({
      platform: 'chatgpt',
      conversationId: 'chatgpt:conv:chat-one',
      conversationUrl: 'https://chatgpt.com/c/chat-one',
      turnId: 'reply-a',
    });
    expect(JSON.stringify([...harness.storage.local])).not.toMatch(/user-1|personal/);
    // ChatGPT's timeline names turns by its own ids, so nothing is published to it.
    expect(timelineAnnotations.snapshot()).toEqual([]);
  });

  it.each([
    ['no ids', null],
    ['a user without a workspace', ['user-1', '']],
  ] as const)('saves nothing and says so with %s', async (_name, ids) => {
    signIn(ids as readonly [string, string] | null);
    await start();
    await highlight('a', 'target');
    expect(annotationKeys()).toEqual([]);
    expect(markTexts()).toEqual([]);
    expect(toasts.show).toHaveBeenCalledWith(
      expect.objectContaining({
        message: expect.stringContaining('account could not be identified') as string,
        tone: 'error',
      }),
    );
  });

  it('never shows one workspace the highlights of another, and restores them on return', async () => {
    await start();
    await highlight('a', 'target');
    signIn(TEAM);
    await Promise.resolve();
    expect(markTexts()).toEqual([]);
    await settle();
    expect(markTexts()).toEqual([]);
    await highlight('b', 'Second');
    expect(markTexts()).toEqual(['Second']);
    expect((await stored(PERSONAL)).map((r) => r.anchor.quote.exact)).toEqual(['target']);
    expect((await stored(TEAM)).map((r) => r.anchor.quote.exact)).toEqual(['Second']);
    signIn(null);
    await settle();
    expect(markTexts()).toEqual([]);
    signIn(PERSONAL);
    await settle();
    expect(markTexts()).toEqual(['target']);
  });

  it('drops a save whose account changed while it was waiting', async () => {
    await start();
    await select('a', 'target');
    highlightButton()!.click();
    signIn(TEAM);
    await settle();
    expect(markTexts()).toEqual([]);
    expect(await stored(TEAM)).toEqual([]);
  });

  it('restores marks when a virtualized reply mounts again', async () => {
    await start();
    await highlight('a', 'target');
    document.querySelector('[data-turn-key="a"]')!.remove();
    await settle();
    expect(markTexts()).toEqual([]);
    document
      .querySelector('main')!
      .insertAdjacentHTML('afterbegin', turnHtml('a', 'Alpha target Omega'));
    await settle();
    expect(markTexts()).toEqual(['target']);
  });

  it('leaves correct marks untouched while another reply streams', async () => {
    await start();
    await highlight('a', 'target');
    const writes: MutationRecord[] = [];
    const observer = new MutationObserver((records) => writes.push(...records));
    observer.observe(document.querySelector('[data-turn-key="a"]')!, {
      subtree: true,
      childList: true,
      attributes: true,
      characterData: true,
    });
    for (const token of [' one', ' two', ' three']) {
      replyText('b').append(token);
      await settle();
    }
    expect(writes).toEqual([]);
    observer.disconnect();
    expect(markTexts()).toEqual(['target']);
  });

  it('offers no highlight on a reply still being written, and marks it once finished', async () => {
    await start();
    await highlight('a', 'target');
    showChat(turnHtml('a', 'Alpha target Omega', 'chat-one', 'in_progress'));
    await select('a', 'Omega');
    expect(highlightButton()).toBeNull();
    expect(markTexts()).toEqual([]);
    document
      .querySelector('[data-turn-key="a"]')!
      .setAttribute('data-talvt-turn-state', 'complete');
    await settle();
    expect(markTexts()).toEqual(['target']);
    await select('a', 'Alpha');
    expect(highlightButton()).not.toBeNull();
  });

  it('forgets a selection made under another account', async () => {
    await start();
    await select('a', 'target');
    const button = highlightButton()!;
    signIn(TEAM);
    await settle();
    expect(document.querySelector('.gv-highlight-action')!.closest('.gv-hidden')).not.toBeNull();
    button.click();
    await settle();
    expect(annotationKeys()).toEqual([]);
  });

  it('never reads a selection still settling when the account changes', async () => {
    await start();
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(selectText(replyText('a'), 'target'));
    document.dispatchEvent(new KeyboardEvent('keyup', { key: 'Shift' }));
    signIn(TEAM);
    await settle();
    expect(highlightButton()).toBeNull();
  });

  it('goes to a highlight opened from the library in the chat already on screen', async () => {
    await start();
    await highlight('a', 'target');
    const [record] = await stored(PERSONAL);
    const scroll = vi.fn();
    document.querySelector<HTMLElement>(MARK)!.scrollIntoView = scroll;
    for (const times of [1, 2]) {
      goTo(`/c/chat-one#gv-highlight-${record.id}`);
      await settle();
      expect(scroll).toHaveBeenCalledTimes(times);
    }
  });

  it('follows chats, including one ChatGPT only unhides', async () => {
    await start();
    await highlight('a', 'target');
    const first = document.querySelector('main')!;
    first.style.display = 'none';
    first.insertAdjacentHTML('afterend', `<main>${turnHtml('c', 'Other chat', 'chat-two')}</main>`);
    goTo('/c/chat-two');
    await settle();
    expect(markTexts()).toEqual([]);
    history.pushState(null, '', '/c/chat-one');
    first.nextElementSibling!.setAttribute('style', 'display: none');
    first.style.display = '';
    await settle();
    expect(markTexts()).toEqual(['target']);
  });

  it('highlights in a chat just started, and never files its reply under the next chat', async () => {
    history.replaceState(null, '', '/');
    showChat();
    await start();
    history.pushState(null, '', '/c/chat-new');
    showChat(turnHtml('a', 'Alpha target Omega', 'local-chatgpt:draft'));
    await settle();
    // The next chat's route comes first, with the reply still on screen.
    history.pushState(null, '', '/c/chat-two');
    await select('a', 'target');
    expect(highlightButton()).toBeNull();

    history.pushState(null, '', '/c/chat-new');
    await highlight('a', 'target');
    expect((await stored(PERSONAL)).map((record) => record.conversationId)).toEqual([
      'chatgpt:conv:chat-new',
    ]);
  });

  it('offers nothing in a new chat, a prompt or across replies', async () => {
    await start();
    const selection = window.getSelection()!;
    const across = document.createRange();
    across.setStart(replyText('a').firstChild!, 0);
    across.setEnd(replyText('b').firstChild!, 3);
    const prompt = document.createRange();
    prompt.selectNodeContents(document.querySelector('[data-user-message-bubble]')!);
    for (const range of [across, prompt]) {
      selection.removeAllRanges();
      selection.addRange(range);
      document.dispatchEvent(new MouseEvent('mouseup'));
      await settle();
      expect(highlightButton()).toBeNull();
    }
    history.replaceState(null, '', '/c/local-chatgpt:uuid');
    await select('a', 'target');
    expect(highlightButton()).toBeNull();
  });

  it('removes its toolbar, marks and listeners when switched off, and keeps the records', async () => {
    const before = harness.ledger.openListeners();
    await start();
    await highlight('a', 'target');
    await select('b', 'Second');
    await scope!.dispose();
    scope = null;
    expect(document.querySelector('[class*="gv-"]')).toBeNull();
    expect(replyText('a').childNodes).toHaveLength(1);
    expect(harness.ledger.openListeners()).toEqual(before);
    expect(harness.ledger.openObservers()).toEqual([]);
    expect(await stored(PERSONAL)).toHaveLength(1);
  });
});
