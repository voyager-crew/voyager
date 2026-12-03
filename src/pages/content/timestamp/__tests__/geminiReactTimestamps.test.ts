// @vitest-environment-options { "url": "https://gemini.google.com/app/a" }
/**
 * Message times on the React frontend some accounts get (#1113). The fixture keeps the structure
 * and data attributes of the reporter's Site check picks: each exchange is an `article` in
 * `[data-chat-scrollport]`, the prompt a `section[data-test-id="user-query"]`, and the reply's
 * inner node carries `data-model-response-turn-id`. The later picks also show a `data-turn-id` on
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

vi.mock('webextension-polyfill', async () =>
  (await import('../../timeline/__tests__/geminiTimelineHarness')).polyfillMock(),
);

const SERVER_TIME = new Date(2024, 0, 1, 0, 0, 1).getTime();
type StoredTimes = { version: number; conversations: Record<string, Record<string, number>> };
let ext: ExtensionFake;
let stopTimestamps: () => void;
let stopHistory: () => void;

function exchange(
  prompt: string,
  replyId: string | null,
  promptTurnId: string | null = `native-${prompt.toLowerCase().replace(/\W+/g, '-')}`,
): string {
  const id = replyId === null ? '' : ` data-model-response-turn-id="${replyId}"`;
  const turnId = promptTurnId === null ? '' : ` data-turn-id="${promptTurnId}"`;
  return `<article><div><div>
    <section data-test-id="user-query"${turnId}>
      <div data-testid="user-prompt-bubble"><div data-testid="user-prompt-content"><p>${prompt}</p></div></div>
    </section>
    <section data-test-id="model-response" data-turn-status>
      <div${id} data-highlight-to-ask-host data-inline-copy-host><div><p><span>answer</span></p></div></div>
      <div role="toolbar" data-testid="chat-response-action-bar"></div>
    </section>
  </div></div></article>`;
}

function mountConversation(...exchanges: string[]): HTMLElement {
  document.body.innerHTML = `<div data-chat-container>
    <div data-chat-scrollport data-id><div role="presentation">${exchanges.join('')}</div></div>
    <div data-chat-composer-dock><form><div role="textbox" data-test-id="prompt-input" data-lexical-editor="true" contenteditable="true"><p><br></p></div></form></div>
  </div>`;
  return document.querySelector<HTMLElement>('[data-chat-scrollport] [role="presentation"]')!;
}

function saved(): Record<string, number> | undefined {
  return ext.read<StoredTimes>('local', StorageKeys.GV_MESSAGE_TIMESTAMPS)?.conversations[
    'gemini:conv:a'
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
  it('records and shows the send time of a new prompt, above its section', async () => {
    const list = mountConversation(exchange('Earlier prompt', 'turn-a'));
    await startTimestamps();
    await settle(801);
    expect(saved()).toBeUndefined();

    list.insertAdjacentHTML('beforeend', exchange('New prompt', 'turn-b'));
    await settle(201);

    expect(saved()?.['rt-turn-b']).toBe(Date.now() - 1);
    const section = promptSection('New prompt');
    const label = section.previousElementSibling;
    expect(label?.classList.contains('gv-timestamp')).toBe(true);
    expect(label?.textContent).toContain('2026-09-05');
    expect(section.querySelector('.gv-timestamp')).toBeNull();
    // The earlier prompt was already there: no time is made up for it.
    expect(promptSection('Earlier prompt').previousElementSibling).toBeNull();
  });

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

  it('records a new prompt once its reply id arrives on a still page', async () => {
    const list = mountConversation(exchange('Earlier prompt', 'turn-a'));
    await startTimestamps();
    await settle(801);
    list.insertAdjacentHTML('beforeend', exchange('Pending prompt', null));
    await settle(201);
    expect(saved()).toBeUndefined();

    const reply = promptSection('Pending prompt').nextElementSibling!.firstElementChild!;
    reply.setAttribute('data-model-response-turn-id', 'turn-b');
    await settle(201);

    expect(saved()?.['rt-turn-b']).toBe(Date.now() - 1);
    expect(promptSection('Pending prompt').previousElementSibling?.textContent).toContain(
      '2026-09-05',
    );
  });

  it('gives no key when an exchange cannot name a single turn', () => {
    const list = mountConversation(exchange('Only prompt', 'turn-a'));
    const article = list.querySelector('article')!;
    expect(readReactTurnKey(promptSection('Only prompt'))).toBe('rt-turn-a');
    article.querySelector('div')!.insertAdjacentHTML('beforeend', exchange('Second', 'turn-b'));
    // Two prompts in one article: which reply id is the first prompt's would be a guess.
    expect(readReactTurnKey(promptSection('Only prompt'))).toBeNull();
  });
});
