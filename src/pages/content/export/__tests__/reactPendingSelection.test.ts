// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://gemini.google.com/app/abc" }
/**
 * React replies get data-model-response-turn-id only once streaming has started.
 * Selecting messages for export while a reply streams must keep them selected
 * and still export them when that id arrives.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

import { requireBundledSiteAdapter } from '@/features/plugins/catalog/sites';

import { buildGeminiAdapter } from '../adapter/platform/gemini';
import { createConversationCollector } from '../conversationCollector';
import { startExportSelectionSession } from '../exportSelectionSession';

function exchange(prompt: string, answer: string, replyId: string | null): string {
  const id = replyId ? ` data-model-response-turn-id="${replyId}"` : '';
  return `<article><div><div>
    <section data-test-id="user-query">
      <div data-testid="user-prompt-bubble"><div data-testid="user-prompt-content"><p>${prompt}</p></div></div>
    </section>
    <section data-test-id="model-response" data-turn-status>
      <div${id} data-highlight-to-ask-host data-inline-copy-host><div><p><span>${answer}</span></p></div></div>
      <div role="toolbar" data-testid="chat-response-action-bar"></div>
    </section>
  </div></div></article>`;
}

function mountStreamingChat(): void {
  document.body.innerHTML = `<main><div data-chat-container>
    <div data-chat-scrollport data-id><div role="presentation">
      ${exchange('First question', 'First answer', 'r_aaaaaaaaaaaaaaaa')}
      ${exchange('Second question', 'Partial answer', null)}
    </div></div>
  </div></main>`;
}

function makeCollector() {
  const site = requireBundledSiteAdapter('gemini');
  return createConversationCollector(buildGeminiAdapter(site));
}

afterEach(() => {
  vi.useRealTimers();
  document.body.replaceChildren();
});

describe('export selection on React while a reply receives its turn id', () => {
  it('keeps the selected message checked when the streaming reply gets its id', async () => {
    vi.useFakeTimers();
    mountStreamingChat();
    const collector = makeCollector();
    const session = startExportSelectionSession({
      t: (key) => key,
      readMessages: () => collector.collectSelectionMessages(),
      anchors: collector,
      initialSelectedMessageId: null,
      selectAllInitially: false,
      isSameConversation: () => true,
      abortExport: () => {},
      onConfirm: async () => {},
    });
    try {
      const prompts = Array.from(
        document.querySelectorAll<HTMLElement>('section[data-test-id="user-query"]'),
      );
      const secondPrompt = prompts[1];
      secondPrompt.querySelector<HTMLButtonElement>('.gv-export-msg-checkbox')!.click();
      expect(
        secondPrompt.querySelector('.gv-export-msg-checkbox')?.getAttribute('aria-pressed'),
      ).toBe('true');

      // Live Gemini attaches the response id after streaming begins, and streams more DOM.
      const secondReply = document.querySelectorAll<HTMLElement>(
        'section[data-test-id="model-response"]',
      )[1];
      secondReply
        .querySelector('[data-highlight-to-ask-host]')!
        .setAttribute('data-model-response-turn-id', 'r_bbbbbbbbbbbbbbbb');
      secondReply
        .querySelector('[data-inline-copy-host] div')!
        .insertAdjacentHTML('beforeend', '<p>more tokens</p>');

      await Promise.resolve();
      await vi.advanceTimersByTimeAsync(600);

      const stillPressed = Array.from(
        document.querySelectorAll<HTMLButtonElement>(
          '.gv-export-msg-checkbox[aria-pressed="true"]',
        ),
      ).filter((box) => box.closest('.gv-export-msg-host') === secondPrompt);
      expect(stillPressed).toHaveLength(1);
      expect(
        document.querySelector<HTMLButtonElement>('[data-gv-export-action="export"]')?.disabled,
      ).toBe(false);
    } finally {
      session.cancel();
      await session.done;
      collector.releaseCanvasDocs();
    }
  });

  it('still exports a turn selected under its pre-id key after the reply gets its id', () => {
    mountStreamingChat();
    const collector = makeCollector();
    try {
      const messages = collector.collectSelectionMessages();
      const selectedIds = new Set(
        messages
          .filter((message) => message.role === 'user' && message.text === 'Second question')
          .map((message) => message.messageId),
      );
      expect(selectedIds.size).toBe(1);

      document
        .querySelectorAll('section[data-test-id="model-response"]')[1]
        .querySelector('[data-highlight-to-ask-host]')!
        .setAttribute('data-model-response-turn-id', 'r_bbbbbbbbbbbbbbbb');

      expect(collector.turnsForMessageIds(selectedIds)).toHaveLength(1);
    } finally {
      collector.releaseCanvasDocs();
    }
  });

  it('marks a star made after the pending turn got its id', () => {
    mountStreamingChat();
    const collector = makeCollector();
    try {
      const selected = new Set(collector.collectSelectionMessages().map((m) => m.messageId));
      document
        .querySelectorAll('section[data-test-id="model-response"]')[1]
        .querySelector('[data-highlight-to-ask-host]')!
        .setAttribute('data-model-response-turn-id', 'r_bbbbbbbbbbbbbbbb');

      const turns = collector.turnsForMessageIds(selected, new Set(['s-bbbbbbbbbbbbbbbb']));
      expect(turns.map((turn) => turn.starred)).toEqual([false, true]);
    } finally {
      collector.releaseCanvasDocs();
    }
  });

  it('keeps a selected pending turn apart from history loaded above it', () => {
    mountStreamingChat();
    const collector = makeCollector();
    try {
      const pending = collector
        .collectSelectionMessages()
        .filter((message) => message.text === 'Second question');
      document
        .querySelector('[role="presentation"]')!
        .insertAdjacentHTML('afterbegin', exchange('Older question', 'Older answer', null));

      const selected = new Set(pending.map((message) => message.messageId));
      const turns = collector.turnsForMessageIds(selected);
      expect(turns).toHaveLength(1);
      expect(JSON.stringify(turns[0])).toContain('Second question');
    } finally {
      collector.releaseCanvasDocs();
    }
  });
});
