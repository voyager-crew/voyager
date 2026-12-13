// @vitest-environment-options { "url": "https://gemini.google.com/app/a" }
/**
 * Message times on the React frontend some accounts get (#1113). The fixture keeps the structure
 * and data attributes of the reporter's Site check picks: the turns sit in an `article` in
 * `[data-chat-scrollport]`, the prompt a `section[data-test-id="user-query"]`, and the reply's
 * inner node carries `data-model-response-turn-id`. The 2.4.0 diagnostics showed one article
 * holding two prompts and two reply ids, so `chatArticle` puts every exchange in one article, the
 * newest in `latest-turn-exchange`; `exchange` keeps one article per exchange. The later picks also show a `data-turn-id` on
 * the prompt section, which Voyager's own turn source writes (the earlier picks, taken before
 * Voyager knew this UI, lack it). Values were redacted in the reports, so these are made up; the
 * default prompt id is not positional, as a native one would be.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { StorageKeys } from '@/core/types/common';

import { readReactTurnKey } from '../../fork/turnId';
import {
  type ExtensionFake,
  installExtension,
  settle,
} from '../../timeline/__tests__/geminiTimelineHarness';
import { mountAccount } from './accountFixture';

vi.mock('webextension-polyfill', async () =>
  (await import('../../timeline/__tests__/geminiTimelineHarness')).polyfillMock(),
);

const SERVER_TIME = new Date(2024, 0, 1, 0, 0, 1).getTime();
type StoredTimes = { version: number; conversations: Record<string, Record<string, number>> };
let ext: ExtensionFake;
let stopTimestamps: () => void;
let stopHistory: () => void;

/** One exchange's wrapper with its prompt and reply sections. */
function turn(
  prompt: string,
  replyId: string | null,
  promptTurnId: string | null = `native-${prompt.toLowerCase().replace(/\W+/g, '-')}`,
  latest = false,
): string {
  const id = replyId === null ? '' : ` data-model-response-turn-id="${replyId}"`;
  const turnId = promptTurnId === null ? '' : ` data-turn-id="${promptTurnId}"`;
  const marker = latest ? ' data-testid="latest-turn-exchange"' : '';
  return `<div${marker}>
    <section data-test-id="user-query"${turnId}>
      <div data-testid="user-prompt-bubble"><div data-testid="user-prompt-content"><p>${prompt}</p></div></div>
    </section>
    <section data-test-id="model-response" data-turn-status>
      <div${id} data-highlight-to-ask-host data-inline-copy-host><div><p><span>answer</span></p></div></div>
      <div role="toolbar" data-testid="chat-response-action-bar"></div>
    </section>
  </div>`;
}

/** An article holding one exchange. */
function exchange(prompt: string, replyId: string | null, promptTurnId?: string | null): string {
  return `<article><div>${turn(prompt, replyId, promptTurnId)}</div></article>`;
}

/** One article holding every exchange of the chat, as the reporter's 2.4.0 diagnostics showed. */
function chatArticle(...turns: string[]): string {
  return `<article><div>${turns.join('')}</div></article>`;
}

/** The wrapper that lists a chat article's exchanges. */
function exchangeList(): HTMLElement {
  return document.querySelector<HTMLElement>('[data-chat-scrollport] article > div')!;
}

function mountConversation(...exchanges: string[]): HTMLElement {
  document.body.innerHTML = `<div data-chat-container>
    <div data-chat-scrollport data-id><div role="presentation">${exchanges.join('')}</div></div>
    <div data-chat-composer-dock><form><div role="textbox" data-test-id="prompt-input" data-lexical-editor="true" contenteditable="true"><p><br></p></div></form></div>
  </div>`;
  return document.querySelector<HTMLElement>('[data-chat-scrollport] [role="presentation"]')!;
}

function saved(suffix = ''): Record<string, number> | undefined {
  return ext.read<StoredTimes>('local', StorageKeys.GV_MESSAGE_TIMESTAMPS)?.conversations[
    'gemini:conv:a' + suffix
  ];
}

function promptSection(prompt: string): HTMLElement {
  return Array.from(
    document.querySelectorAll<HTMLElement>('section[data-test-id="user-query"]'),
  ).find((section) => section.textContent?.includes(prompt))!;
}

function captureHistory(responseId: string, prompt: string): void {
  const turn = [['c_a', responseId], null, [[prompt]], [Math.floor(SERVER_TIME / 1000), 0]];
  const rows = JSON.stringify([
    ['wrb.fr', 'hNvQHb', JSON.stringify([[turn], null]), null, null, null, 'generic'],
  ]);
  window.dispatchEvent(
    new MessageEvent('message', {
      source: window,
      origin: location.origin,
      data: {
        source: 'gv-history-observer',
        type: 'capture',
        payload: { id: `history-${responseId}`, body: `)]}'\n\n${rows.length}\n${rows}\n` },
      },
    }),
  );
}

async function startTimestamps(): Promise<void> {
  const api = await import('../messageTimestampPageService');
  stopTimestamps = api.startMessageTimestampPageService();
  await api.whenMessageTimestampsReady();
}

beforeEach(async () => {
  vi.useFakeTimers();
  vi.resetModules();
  vi.setSystemTime(new Date(2026, 8, 5, 12));
  localStorage.clear();
  document.body.innerHTML = '';
  history.replaceState({}, '', '/app/a');
  ext = installExtension();
  ext.seed('sync', { [StorageKeys.GV_SHOW_MESSAGE_TIMESTAMPS]: true });
  stopTimestamps = () => {};
  stopHistory = (await import('../historyTimestampPageService')).startHistoryTimestampPageService();
  await settle(0);
});

afterEach(async () => {
  stopTimestamps();
  stopHistory();
  await vi.runOnlyPendingTimersAsync();
  vi.useRealTimers();
  document.body.innerHTML = '';
});

describe('message timestamps on the Gemini React frontend', () => {
  it('persists only this visit’s new times on first proof and never promotes an older fallback', async () => {
    const { buildTimestampConversationId } = await import('../messageTimestampIdentity');
    ext.seed('local', {
      [StorageKeys.GV_MESSAGE_TIMESTAMPS]: {
        version: 2,
        conversations: { 'gemini:conv:a': { 'rt-turn-a': SERVER_TIME } },
      },
    });
    const list = mountConversation(exchange('Earlier prompt', 'turn-a'));
    await startTimestamps();
    await settle(801);
    list.insertAdjacentHTML('beforeend', exchange('New prompt', 'turn-b'));
    await settle(201);
    const time = Date.now() - 1;
    expect(saved()?.['rt-turn-b']).toBeUndefined();
    document.body.insertAdjacentHTML(
      'afterbegin',
      '<button data-email="active@example.org"></button>',
    );
    await settle(201);
    const stored = ext.read<StoredTimes>('local', StorageKeys.GV_MESSAGE_TIMESTAMPS);
    expect(stored?.conversations[buildTimestampConversationId(location.href)]).toEqual({
      'rt-turn-b': time,
    });
    expect(saved()).toEqual({ 'rt-turn-a': SERVER_TIME });
  });

  it('records and shows the send time of a new prompt, above its section', async () => {
    const list = mountConversation(exchange('Earlier prompt', 'turn-a'));
    const suffix = mountAccount();
    await startTimestamps();
    await settle(801);
    expect(saved(suffix)).toBeUndefined();

    list.insertAdjacentHTML('beforeend', exchange('New prompt', 'turn-b'));
    await settle(201);

    expect(saved(suffix)?.['rt-turn-b']).toBe(Date.now() - 1);
    const section = promptSection('New prompt');
    const label = section.previousElementSibling;
    expect(label?.classList.contains('gv-timestamp')).toBe(true);
    expect(label?.textContent).toContain('2026-09-05');
    expect(section.querySelector('.gv-timestamp')).toBeNull();
    // The earlier prompt was already there: no time is made up for it.
    expect(promptSection('Earlier prompt').previousElementSibling).toBeNull();
  });

  it.each(['/app/a', '/u/2/app/a'])(
    'keeps old times hidden across a remount after account loss on %s',
    async (route) => {
      history.replaceState({}, '', route);
      const { buildTimestampConversationId } = await import('../messageTimestampIdentity');
      const cid = buildTimestampConversationId(location.href);
      mountConversation(exchange('New prompt', 'turn-b'));
      const suffix = mountAccount();
      const verified = buildTimestampConversationId(location.href, suffix);
      ext.seed('local', {
        [StorageKeys.GV_MESSAGE_TIMESTAMPS]: {
          version: 2,
          conversations: {
            [cid]: { 'rt-turn-b': SERVER_TIME },
            [verified]: { 'rt-turn-b': SERVER_TIME + 1000 },
          },
        },
      });
      await settle(201);
      await startTimestamps();
      await settle(801);
      const label = () => promptSection('New prompt').previousElementSibling?.textContent;
      expect(label()).toBe('2024-01-01 00:00:02');
      document.querySelector('[data-email]')!.remove();
      await settle(801);
      expect(label()).toBeUndefined();
      stopTimestamps();
      await startTimestamps();
      await settle(801);
      expect(label()).toBeUndefined();
      mountAccount();
      await settle(801);
      expect(label()).toBe('2024-01-01 00:00:02');
    },
  );

  it('keeps a recorded time across a reload', async () => {
    ext.seed('local', {
      [StorageKeys.GV_MESSAGE_TIMESTAMPS]: {
        version: 2,
        conversations: { 'gemini:conv:a': { 'rt-turn-b': SERVER_TIME } },
      },
    });
    mountConversation(exchange('Earlier prompt', 'turn-a'), exchange('New prompt', 'turn-b'));
    await startTimestamps();
    await settle(801);
    expect(promptSection('New prompt').previousElementSibling?.textContent).toBe(
      '2024-01-01 00:00:01',
    );
    expect(promptSection('Earlier prompt').previousElementSibling).toBeNull();
  });

  it('shows the server time of a history turn whose reply id is a response id', async () => {
    mountConversation(exchange('Old prompt', 'r_9f3b2c1d4e5a6b70'));
    await startTimestamps();
    await settle(801);
    captureHistory('r_9f3b2c1d4e5a6b70', 'Old prompt');
    await settle(0);
    expect(promptSection('Old prompt').previousElementSibling?.textContent).toBe(
      '2024-01-01 00:00:01',
    );
  });

  it.each([
    ['no prompt id', null],
    ["Voyager's positional id", 'u-0'],
    ['a native prompt id', 'native-older'],
  ])(
    'gives no send time to an older prompt that loads above the conversation, with %s',
    async (_, promptTurnId) => {
      const list = mountConversation(exchange('Recent prompt', 'turn-b'));
      await startTimestamps();
      await settle(801);
      list.insertAdjacentHTML('afterbegin', exchange('Older prompt', 'turn-a', promptTurnId));
      await settle(201);
      expect(saved()).toBeUndefined();
      expect(document.querySelector('.gv-timestamp')).toBeNull();
    },
  );

  it('records nothing for a prompt whose exchange has no reply id yet', async () => {
    const list = mountConversation(exchange('Earlier prompt', 'turn-a'));
    await startTimestamps();
    await settle(801);
    list.insertAdjacentHTML('beforeend', exchange('Pending prompt', null));
    await settle(201);
    expect(saved()).toBeUndefined();
    expect(document.querySelector('.gv-timestamp')).toBeNull();
  });

  it.each(['attribute', 'subtree'])(
    'records a new prompt when a reply id arrives by %s',
    async (mode) => {
      const list = mountConversation(exchange('Earlier prompt', 'turn-a'));
      const suffix = mountAccount();
      await startTimestamps();
      await settle(801);
      list.insertAdjacentHTML('beforeend', exchange('Pending prompt', null));
      await settle(201);
      expect(saved(suffix)).toBeUndefined();

      const reply = promptSection('Pending prompt').nextElementSibling!.firstElementChild!;
      if (mode === 'attribute') reply.setAttribute('data-model-response-turn-id', 'turn-b');
      else reply.innerHTML = '<div><span data-model-response-turn-id="turn-b">Answer</span></div>';
      await settle(201);

      expect(saved(suffix)?.['rt-turn-b']).toBe(Date.now() - 1);
      expect(promptSection('Pending prompt').previousElementSibling?.textContent).toContain(
        '2026-09-05',
      );
    },
  );

  it('pairs each prompt with the reply after it when one article holds the whole chat', () => {
    mountConversation(
      chatArticle(
        turn('First prompt', 'r_aaaaaaaaaaaaaaaa'),
        turn('Second prompt', 'r_bbbbbbbbbbbbbbbb', undefined, true),
      ),
    );
    expect(readReactTurnKey(promptSection('First prompt'))).toBe('s-aaaaaaaaaaaaaaaa');
    expect(readReactTurnKey(promptSection('Second prompt'))).toBe('s-bbbbbbbbbbbbbbbb');
    const bubble = promptSection('Second prompt').querySelector(
      '[data-testid="user-prompt-bubble"]',
    );
    expect(readReactTurnKey(bubble)).toBe('s-bbbbbbbbbbbbbbbb');
  });

  it("gives no key to a prompt whose own reply has no id or two, never the next turn's", () => {
    mountConversation(chatArticle(turn('Pending prompt', null), turn('Odd prompt', 'turn-a')));
    promptSection('Odd prompt').nextElementSibling!.insertAdjacentHTML(
      'beforeend',
      '<div data-model-response-turn-id="turn-b"></div>',
    );
    expect(readReactTurnKey(promptSection('Pending prompt'))).toBeNull();
    expect(readReactTurnKey(promptSection('Odd prompt'))).toBeNull();
  });

  it('records and shows a new prompt sent into a chat whose article holds every exchange', async () => {
    mountConversation(chatArticle(turn('Earlier prompt', 'r_aaaaaaaaaaaaaaaa', undefined, true)));
    const suffix = mountAccount();
    await startTimestamps();
    await settle(801);
    expect(saved(suffix)).toBeUndefined();

    exchangeList()
      .querySelector('[data-testid="latest-turn-exchange"]')!
      .removeAttribute('data-testid');
    exchangeList().insertAdjacentHTML(
      'beforeend',
      turn('New prompt', 'r_bbbbbbbbbbbbbbbb', undefined, true),
    );
    await settle(201);

    expect(saved(suffix)?.['s-bbbbbbbbbbbbbbbb']).toBe(Date.now() - 1);
    expect(promptSection('New prompt').previousElementSibling?.textContent).toContain('2026-09-05');
    expect(promptSection('Earlier prompt').previousElementSibling).toBeNull();
  });

  it('keeps the label above its own prompt when row wrappers hold the whole chat', async () => {
    mountConversation(chatArticle(turn('Earlier prompt', 'r_aaaaaaaaaaaaaaaa')));
    await startTimestamps();
    await settle(801);
    exchangeList().insertAdjacentHTML('beforeend', turn('New prompt', 'r_bbbbbbbbbbbbbbbb'));
    for (const row of [exchangeList(), ...Array.from(exchangeList().children)]) {
      (row as HTMLElement).style.display = 'flex';
      (row as HTMLElement).style.flexDirection = 'row';
    }
    await settle(201);

    const label = document.querySelector('.gv-timestamp');
    expect(label?.parentElement).toBe(exchangeList());
    expect(label?.nextElementSibling?.textContent).toContain('New prompt');
    expect(label?.nextElementSibling?.textContent).not.toContain('Earlier prompt');
  });

  it('shows the server time of a history turn in a chat held by one article', async () => {
    mountConversation(
      chatArticle(
        turn('Old prompt', 'r_9f3b2c1d4e5a6b70'),
        turn('Later prompt', 'r_0a1b2c3d4e5f6071', undefined, true),
      ),
    );
    await startTimestamps();
    await settle(801);
    captureHistory('r_9f3b2c1d4e5a6b70', 'Old prompt');
    await settle(0);
    expect(promptSection('Old prompt').previousElementSibling?.textContent).toBe(
      '2024-01-01 00:00:01',
    );
    expect(promptSection('Later prompt').previousElementSibling).toBeNull();
  });
});
