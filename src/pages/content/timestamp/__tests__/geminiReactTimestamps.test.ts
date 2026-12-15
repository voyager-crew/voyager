// @vitest-environment-options { "url": "https://gemini.google.com/app/a" }
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { StorageKeys } from '@/core/types/common';

import { readReactTurnKey } from '../../fork/turnId';
import {
  type ExtensionFake,
  installExtension,
  settle,
} from '../../timeline/__tests__/geminiTimelineHarness';
import { mountAccount } from './accountFixture';
import {
  turn,
  exchange,
  chatArticle,
  exchangeList,
  mountConversation,
} from './reactTimestampFixture';

vi.mock('webextension-polyfill', async () =>
  (await import('../../timeline/__tests__/geminiTimelineHarness')).polyfillMock(),
);

const SERVER_TIME = new Date(2024, 0, 1, 0, 0, 1).getTime();
type StoredTimes = { version: number; conversations: Record<string, Record<string, number>> };
let ext: ExtensionFake;
let stopTimestamps: () => void;
let stopHistory: () => void;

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

function submitPrompt(text: string, clear = true): void {
  const input = document.querySelector<HTMLElement>('[data-lexical-editor]')!;
  input.textContent = text;
  input.closest('form')!.dispatchEvent(new Event('submit', { bubbles: true }));
  if (clear) input.textContent = '';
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
  it('keeps the actual first send through draft navigation and a delayed reply id', async () => {
    history.replaceState({}, '', '/app');
    mountConversation(chatArticle());
    const suffix = mountAccount();
    await settle(501);
    await startTimestamps();
    const sentAt = Date.now();
    submitPrompt('First prompt');
    history.pushState({}, '', '/app/a');
    exchangeList().insertAdjacentHTML('beforeend', turn('First prompt', null, null, true));
    await settle(1100);
    expect(saved(suffix)).toBeUndefined();
    const reply = promptSection('First prompt').nextElementSibling!.firstElementChild!;
    reply.setAttribute('data-model-response-turn-id', 'r_aaaaaaaaaaaaaaaa');
    await settle(301);
    expect(saved(suffix)).toEqual({ 's-aaaaaaaaaaaaaaaa': sentAt });
    expect(document.querySelector('.gv-timestamp')?.textContent).toBe('2026-09-05 12:00:00');
    captureHistory('r_aaaaaaaaaaaaaaaa', 'First prompt');
    await settle(1);
    expect(saved(suffix)).toEqual({ 's-aaaaaaaaaaaaaaaa': SERVER_TIME });
  });

  it.each(['remount', 'direct replacement', 'next draft', 'prefix', 'slow reply'])(
    'keeps a confirmed draft send through %s while waiting for the reply key',
    async (mode) => {
      history.replaceState({}, '', '/app');
      mountConversation(chatArticle());
      const suffix = mountAccount();
      await settle(501);
      await startTimestamps();
      const sent = Date.now();
      const prompt = mode === 'prefix' ? 'You said: check this' : 'First prompt';
      const input = document.querySelector<HTMLElement>('[data-lexical-editor]')!;
      submitPrompt(prompt, mode !== 'direct replacement');
      if (mode === 'direct replacement') input.replaceWith(input.cloneNode(false));
      if (mode === 'remount') input.replaceWith(input.cloneNode(true));
      history.pushState({}, '', '/app/a');
      exchangeList().insertAdjacentHTML('beforeend', turn(prompt, null, null, true));
      await settle(460);
      if (mode === 'next draft') input.textContent = 'Another draft';
      await settle(mode === 'slow reply' ? 31000 : 1200);
      expect(saved(suffix)).toBeUndefined();
      promptSection(prompt).nextElementSibling!.firstElementChild!.setAttribute(
        'data-model-response-turn-id',
        'turn-a',
      );
      await settle(301);
      expect(saved(suffix)).toEqual({ 'rt-turn-a': sent });
    },
  );

  it.each(['missing', 'nonempty', 'ambiguous'])(
    'rejects a %s replacement editor as proof of sending',
    async (mode) => {
      history.replaceState({}, '', '/app');
      mountConversation(chatArticle());
      mountAccount();
      await settle(501);
      await startTimestamps();
      const input = document.querySelector<HTMLElement>('[data-lexical-editor]')!;
      submitPrompt('Unsent', false);
      if (mode === 'missing') input.remove();
      else if (mode === 'ambiguous')
        input.replaceWith(input.cloneNode(false), input.cloneNode(false));
      else input.replaceWith(input.cloneNode(true));
      history.pushState({}, '', '/app/a');
      exchangeList().insertAdjacentHTML('beforeend', turn('Unsent', 'turn-a'));
      await settle(1400);
      expect(ext.read('local', StorageKeys.GV_MESSAGE_TIMESTAMPS)).toBeUndefined();
    },
  );

  it('timestamps a matching send during startup without dating the preceding history', async () => {
    mountConversation(chatArticle(turn('Old prompt', 'turn-a')));
    const suffix = mountAccount();
    await startTimestamps();
    await settle(100);
    const sentAt = Date.now();
    submitPrompt('Next prompt');
    exchangeList().insertAdjacentHTML('beforeend', turn('Next prompt', 'turn-b'));
    await settle(301);
    expect(saved(suffix)).toEqual({ 'rt-turn-b': sentAt });
  });

  it.each(['Enter', 'click'])(
    'recognizes a React %s send before a delayed reply',
    async (method) => {
      mountConversation(chatArticle(turn('Earlier', 'turn-a')));
      const suffix = mountAccount();
      await startTimestamps();
      await settle(100);
      const sentAt = Date.now();
      const input = document.querySelector<HTMLElement>('[data-lexical-editor]')!;
      input.textContent = 'Sent';
      if (method === 'Enter') {
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      } else {
        input.insertAdjacentHTML(
          'afterend',
          '<button type="button" data-testid="send-button"></button>',
        );
        (input.nextElementSibling as HTMLElement).click();
      }
      input.textContent = '';
      exchangeList().insertAdjacentHTML('beforeend', turn('Sent', null));
      await settle(1200);
      promptSection('Sent').nextElementSibling!.setAttribute(
        'data-model-response-turn-id',
        'turn-b',
      );
      await settle(301);
      expect(saved(suffix)).toEqual({ 'rt-turn-b': sentAt });
    },
  );

  it('does not date an existing prompt when only its reply id loads late', async () => {
    mountConversation(chatArticle(turn('Old prompt', null)));
    mountAccount();
    await startTimestamps();
    await settle(1200);
    promptSection('Old prompt').nextElementSibling!.setAttribute(
      'data-model-response-turn-id',
      'turn-a',
    );
    await settle(301);
    expect(document.querySelector('.gv-timestamp')).toBeNull();
    expect(ext.read('local', StorageKeys.GV_MESSAGE_TIMESTAMPS)).toBeUndefined();
  });

  it('discards a pending draft when a sidebar link opens an old chat with the same prompt', async () => {
    history.replaceState({}, '', '/app');
    mountConversation(chatArticle());
    mountAccount();
    await settle(501);
    await startTimestamps();
    submitPrompt('Hello');
    const link = document.createElement('a');
    link.href = '/app/a';
    link.onclick = (event) => {
      event.preventDefault();
      history.pushState({}, '', link.href);
    };
    document.body.append(link);
    link.click();
    exchangeList().insertAdjacentHTML('beforeend', turn('Hello', 'turn-a'));
    await settle(1200);
    expect(document.querySelector('.gv-timestamp')).toBeNull();
    expect(ext.read('local', StorageKeys.GV_MESSAGE_TIMESTAMPS)).toBeUndefined();
  });

  it.each(['uncleared', 'different prompt', 'other chat', 'other account', 'disabled'])(
    'rejects a pending startup send on %s',
    async (reason) => {
      mountConversation(chatArticle());
      mountAccount();
      await startTimestamps();
      submitPrompt('First prompt', reason !== 'uncleared');
      if (reason === 'other chat') history.pushState({}, '', '/app/b');
      if (reason === 'other account')
        document.querySelector('[data-email]')!.setAttribute('data-email', 'other@example.org');
      if (reason === 'disabled') stopTimestamps();
      exchangeList().insertAdjacentHTML(
        'beforeend',
        turn(reason === 'different prompt' ? 'Earlier' : 'First prompt', 'turn-a'),
      );
      await settle(1100);
      expect(document.querySelector('.gv-timestamp')).toBeNull();
      expect(ext.read('local', StorageKeys.GV_MESSAGE_TIMESTAMPS)).toBeUndefined();
    },
  );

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
