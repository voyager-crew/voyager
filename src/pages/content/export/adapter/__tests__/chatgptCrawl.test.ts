import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  type ContentExtractor,
  createContentExtractor,
} from '@/features/export/services/DOMContentExtractor';
import type { ExportContentDialect } from '@/features/export/services/exportContentDialect';
import { normalizeText } from '@/features/export/services/exportDomPolicy';
import { chatgptAdapter } from '@/features/plugins/sites/adapters/chatgpt';

import {
  type ChatGptCrawlTiming,
  crawlChatGptThread,
  DEFAULT_CHATGPT_CRAWL_BEHAVIOR,
} from '../chatgptCrawl';
import { ChatGptHistoryReader } from '../chatgptHistoryApi';
import { createScrollView } from '../chatgptScrollView';
import { buildChatGptAdapter } from '../platform/chatgpt';
import { conversationTree, stubConversationEndpoint } from './chatgptConversationTree';
import { type FixtureTurn, makeTurns, mountThreadFixture } from './chatgptThreadFixture';

let extractor: ContentExtractor;

const FAST: Partial<ChatGptCrawlTiming> = {
  pollMs: 1,
  settleMs: 4,
  mountTimeoutMs: 400,
  historyIdleMs: 25,
  historyStallMs: 150,
};

beforeEach(() => {
  document.body.replaceChildren();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  extractor = createContentExtractor({
    extractUserImage: (element: HTMLElement) => element.querySelectorAll('img'),
    extractUserText: (
      _lines: NodeListOf<HTMLElement>,
      textParts: string[],
      element: HTMLElement,
    ) => {
      const text = normalizeText(element.textContent || '');
      if (text) textParts.push(text);
    },
    getUserAttachmentCandidates: () => [],
    extractAssistantImage: () => undefined,
    extractFormula: () => undefined,
    extractCodeBlock: () => undefined,
    extractInlineFormula: () => undefined,
  } as unknown as ExportContentDialect);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  history.replaceState(null, '', '/');
});

function ids(turns: readonly FixtureTurn[]): string[] {
  return turns.flatMap((turn) => [
    ...(turn.user !== undefined ? [`${turn.key}:u`] : []),
    ...(turn.assistant !== undefined ? [`${turn.key}:a`] : []),
  ]);
}

describe('crawlChatGptThread', () => {
  it('reads every turn of a virtualized thread that unmounts items while scrolling', async () => {
    const turns = makeTurns(12);
    const fixture = mountThreadFixture({ turns });
    expect(fixture.mountedKeys().length).toBeLessThan(turns.length);
    const unmounted = new Set<string>();
    const observer = new MutationObserver((records) =>
      records.forEach((record) =>
        record.removedNodes.forEach((node) => {
          if (node instanceof HTMLElement && node.dataset.turnKey) {
            unmounted.add(node.dataset.turnKey);
          }
        }),
      ),
    );
    observer.observe(fixture.scroller, { childList: true, subtree: true });

    const messages = await crawlChatGptThread({ extractor, timing: FAST });
    observer.disconnect();

    expect(unmounted.size).toBeGreaterThan(0);
    expect(messages.map((message) => message.id)).toEqual(ids(turns));
    expect(messages.map((message) => message.content.text)).toEqual(
      turns.flatMap((turn) => [turn.user, turn.assistant]),
    );
  });

  it('loads paginated history before reading, so the first turn is the conversation start', async () => {
    const turns = makeTurns(10);
    const fixture = mountThreadFixture({ turns, initiallyLoaded: 2, pageSize: 3 });

    const messages = await crawlChatGptThread({ extractor, timing: FAST });

    expect(fixture.loadedCount()).toBe(turns.length);
    expect(messages[0]?.id).toBe('turn-01:u');
    expect(messages.map((message) => message.id)).toEqual(ids(turns));
  });

  it.each([
    ['over several pages', 3],
    ['in one page', 7],
  ])(
    'keeps scrolling the thread when it overflows only once older history loads (%s)',
    async (_label, pageSize) => {
      vi.useFakeTimers();
      const turns = makeTurns(16, 100);
      const fixture = mountThreadFixture({ turns, initiallyLoaded: 9, pageSize, overscan: 0 });
      expect(fixture.range()).toBe(0);
      vi.spyOn(window, 'scrollTo').mockImplementation(() => {});

      const reading = crawlChatGptThread({ extractor, timing: { ...FAST, pollMs: 10 } });
      const [messages] = await Promise.all([reading, vi.runAllTimersAsync()]);

      expect(fixture.loadedCount()).toBe(turns.length);
      expect(messages.map((message) => message.id)).toEqual(ids(turns));
    },
  );

  it('crosses a turn taller than several viewports without losing its neighbours', async () => {
    const turns = makeTurns(5).map((turn, index) =>
      index === 2 ? { ...turn, height: 9000 } : turn,
    );
    mountThreadFixture({ turns, overscan: 0 });

    const messages = await crawlChatGptThread({ extractor, timing: FAST });

    expect(messages.map((message) => message.id)).toEqual(ids(turns));
  });

  it('reads the visible page, not a cached conversation ChatGPT keeps hidden before it', async () => {
    const turns = makeTurns(4);
    mountThreadFixture({
      turns,
      cachedPageTurns: [{ key: 'cached-1', height: 500, user: 'Old page', assistant: 'Old' }],
    });

    const messages = await crawlChatGptThread({ extractor, timing: FAST });

    expect(messages.map((message) => message.turnKey)).not.toContain('cached-1');
    expect(messages.map((message) => message.id)).toEqual(ids(turns));
  });

  it('measures the list box through the display: contents wrapper ChatGPT puts around it', async () => {
    // A short thread, so nothing waits on older history: the wrapper alone failed it (#1071).
    const turns = makeTurns(4, 300);
    mountThreadFixture({ turns, contentsWrapper: true });

    const messages = await crawlChatGptThread({ extractor, timing: FAST });

    expect(messages.map((message) => message.id)).toEqual(ids(turns));
  });

  it('reads a thread ChatGPT keeps pulling back to its newest turn', async () => {
    const turns = makeTurns(8, 600);
    mountThreadFixture({ turns, pinnedToEnd: true });

    const messages = await crawlChatGptThread({ extractor, timing: FAST });

    expect(messages.map((message) => message.id)).toEqual(ids(turns));
  });

  it('gives a prompt without a reply only a user message', async () => {
    const turns: FixtureTurn[] = [
      ...makeTurns(2),
      { key: 'turn-03', height: 400, user: 'Unanswered prompt' },
    ];
    mountThreadFixture({ turns });

    const messages = await crawlChatGptThread({ extractor, timing: FAST });

    expect(messages.at(-1)).toMatchObject({ id: 'turn-03:u', role: 'user' });
    expect(messages.map((message) => message.id)).not.toContain('turn-03:a');
  });

  it('exports the images ChatGPT generated, including a reply that is only an image', async () => {
    const turns: FixtureTurn[] = [
      {
        key: 'turn-01',
        height: 400,
        user: 'Draw a banana',
        generatedImage: 'blob:https://chatgpt.com/banana',
      },
      {
        key: 'turn-02',
        height: 400,
        user: 'Draw an apple and describe it',
        assistant: 'A red apple.',
        generatedImage: 'blob:https://chatgpt.com/apple',
      },
    ];
    mountThreadFixture({ turns });

    const messages = await crawlChatGptThread({
      extractor: createContentExtractor(buildChatGptAdapter(chatgptAdapter)),
      timing: FAST,
    });

    expect(messages.map((message) => message.id)).toEqual([
      'turn-01:u',
      'turn-01:a',
      'turn-02:u',
      'turn-02:a',
    ]);
    const [, imageOnly, , withText] = messages;
    expect(imageOnly?.role).toBe('assistant');
    expect(imageOnly?.host.getAttribute('data-response-body')).toBe('turn-01-a');
    expect(imageOnly?.content.text).toContain('blob:https://chatgpt.com/banana');
    expect(imageOnly?.content.text).not.toContain('Edit');
    expect(withText?.content.text).toContain('A red apple.');
    expect(withText?.content.text).toContain('blob:https://chatgpt.com/apple');
  });

  it('reads the turns ChatGPT will not load from its conversation endpoint', async () => {
    history.replaceState(null, '', '/c/conv-1');
    const turns = makeTurns(8);
    const fixture = mountThreadFixture({
      turns,
      initiallyLoaded: 3,
      historyDelayMs: Infinity,
      unloadedRoom: 950,
    });
    const fetchMock = stubConversationEndpoint(conversationTree(turns));

    const messages = await crawlChatGptThread({
      extractor,
      timing: FAST,
      history: new ChatGptHistoryReader(),
    });

    expect(fixture.loadedCount()).toBe(3);
    expect(fetchMock).toHaveBeenCalledWith(
      '/backend-api/conversation/conv-1',
      expect.objectContaining({ headers: { Authorization: 'Bearer token' } }),
    );
    expect(messages.map((message) => message.id)).toEqual(ids(turns));
    expect(messages.map((message) => message.content.text)).toEqual(
      turns.flatMap((turn) => [turn.user, turn.assistant]),
    );
    // Older turns carry the ids the page lists, so mounting one later is no branch change.
    expect(messages[0]?.fingerprint).toBe('ids:turn-01 turn-01-a');
    expect(messages[0]?.fingerprint).toBe(messages[1]?.fingerprint);
  });

  it('waits for older history ChatGPT starts loading only after the top looked idle', async () => {
    // Live (#1071): the blank room for unloaded turns showed before the
    // spinner did, the crawl took the thread for fully loaded, and no window
    // over that room ever settled.
    // Host pagination and the crawler must share one clock, independent of CI load.
    vi.useFakeTimers();
    history.replaceState(null, '', '/c/conv-1');
    const turns = makeTurns(21);
    const fixture = mountThreadFixture({
      turns,
      initiallyLoaded: 6,
      pageSize: 10,
      unloadedRoom: 950,
      idleSpinner: false,
      requestDelayMs: 80,
      historyDelayMs: 40,
    });
    const fetchMock = stubConversationEndpoint(conversationTree(turns));

    const reading = crawlChatGptThread({
      extractor,
      timing: { ...FAST, pollMs: 10, historyStallMs: 400 },
      history: new ChatGptHistoryReader(),
    });

    const [messages] = await Promise.all([reading, vi.runAllTimersAsync()]);
    expect(fixture.loadedCount()).toBe(turns.length);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(messages.map((message) => message.id)).toEqual(ids(turns));
  });

  it('reads each turn once when older pages arrive after the crawl gave up waiting for them', async () => {
    history.replaceState(null, '', '/c/conv-1');
    const turns = makeTurns(21, 3000);
    const fixture = mountThreadFixture({
      turns,
      initiallyLoaded: 6,
      pageSize: 10,
      unloadedRoom: 950,
      historyDelayMs: Infinity,
      // Shorter than the blank room, and prepended turns stay mounted beside the start.
      viewportHeight: 800,
      overscan: 1000,
    });
    const fetchMock = stubConversationEndpoint(conversationTree(turns));
    // The slow page requests answer mid-crawl: one page, then the rest.
    const onProgress = (count: number) => {
      if (count === 1 || count === 3) fixture.loadOlderPage();
    };

    const messages = await crawlChatGptThread({
      extractor,
      timing: FAST,
      history: new ChatGptHistoryReader(),
      onProgress,
    });

    expect(fixture.loadedCount()).toBe(turns.length);
    expect(fetchMock).toHaveBeenCalledWith('/backend-api/conversation/conv-1', expect.anything());
    expect(messages.map((message) => message.id)).toEqual(ids(turns));
  });

  it('fails when older history neither loads nor can be read from the endpoint', async () => {
    history.replaceState(null, '', '/c/conv-1');
    const turns = makeTurns(8);
    mountThreadFixture({ turns, initiallyLoaded: 3, historyDelayMs: Infinity });
    stubConversationEndpoint(conversationTree(turns), 401);

    await expect(
      crawlChatGptThread({ extractor, timing: FAST, history: new ChatGptHistoryReader() }),
    ).rejects.toThrow('chatgpt_export_history_fetch:401');
  });

  it('steps back when a scroll overshoots past every recorded turn', async () => {
    const turns = makeTurns(12);
    mountThreadFixture({ turns, overscan: 0, scrollOvershoot: 4000, overshootWrites: 2 });

    const messages = await crawlChatGptThread({ extractor, timing: FAST });

    expect(messages.map((message) => message.id)).toEqual(ids(turns));
  });

  it('fails when every scroll skips past the recorded turns, rather than leaving a gap', async () => {
    mountThreadFixture({ turns: makeTurns(12), overscan: 0, scrollOvershoot: 4000 });

    await expect(crawlChatGptThread({ extractor, timing: FAST })).rejects.toThrow(
      'chatgpt_export_thread_gap',
    );
  });

  it('waits for a window that renders later than it would otherwise count as settled', async () => {
    // Slower than the settle interval and than the top of the thread takes to
    // look idle, so the reader's window is still mounted when the walk starts.
    const turns = makeTurns(8);
    mountThreadFixture({ turns, renderDelayMs: 40 });

    const messages = await crawlChatGptThread({ extractor, timing: FAST });

    expect(messages.map((message) => message.id)).toEqual(ids(turns));
  });

  it('fails instead of reading a stale window that never moves to the scroll position', async () => {
    const fixture = mountThreadFixture({ turns: makeTurns(8), renderDelayMs: Infinity });
    // Frozen mid-thread: the crawl starts at the first mounted turn, and the
    // window never follows it past the next one.
    fixture.setOffset(5000);
    expect(fixture.mountedKeys()).not.toContain('turn-01');
    expect(fixture.mountedKeys()).not.toContain('turn-08');

    await expect(crawlChatGptThread({ extractor, timing: FAST })).rejects.toThrow(
      'chatgpt_export_thread_unsettled',
    );
  });

  it('fails when a branch switch changes a turn it already read, rather than mixing branches', async () => {
    const fixture = mountThreadFixture({ turns: makeTurns(8) });
    let switched = false;
    const onProgress = (count: number) => {
      if (count < 3 || switched) return;
      switched = true;
      // Regenerating turn 3 keeps its key (the prompt's id) but swaps the
      // reply, and every later turn with it.
      fixture.replaceTurn('turn-03', { replyId: 'turn-03-b', assistant: 'Answer 3, branch 2' });
      fixture.replaceTurn('turn-04', { replyId: 'turn-04-b', assistant: 'Answer 4, branch 2' });
    };

    await expect(crawlChatGptThread({ extractor, timing: FAST, onProgress })).rejects.toThrow(
      'chatgpt_export_thread_changed',
    );
    expect(switched).toBe(true);
  });

  it('reports how many turns it has read', async () => {
    const turns = makeTurns(5);
    mountThreadFixture({ turns });
    const counts: number[] = [];

    await crawlChatGptThread({
      extractor,
      timing: FAST,
      onProgress: (count) => counts.push(count),
    });

    expect(counts).toEqual([1, 2, 3, 4, 5]);
  });

  it('refuses a reply that is still streaming', async () => {
    mountThreadFixture({ turns: makeTurns(3) });
    document
      .querySelector('main')!
      .insertAdjacentHTML(
        'beforeend',
        '<button data-testid="stop-button" aria-label="Stop streaming"></button>',
      );

    await expect(crawlChatGptThread({ extractor, timing: FAST })).rejects.toThrow(
      'chatgpt_export_response_still_generating',
    );
  });

  it('puts the reader back where they were, history loaded above or not', async () => {
    const turns = makeTurns(10);
    const fixture = mountThreadFixture({ turns, initiallyLoaded: 4, pageSize: 3 });
    const fromEnd = 2200;
    fixture.setOffset(fixture.range() - fromEnd);

    await crawlChatGptThread({ extractor, timing: FAST });
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(fixture.range() - fixture.offset()).toBe(fromEnd);
  });

  it('restores the scroll position when the crawl fails', async () => {
    const fixture = mountThreadFixture({
      turns: makeTurns(10),
      initiallyLoaded: 4,
      historyDelayMs: Infinity,
    });
    fixture.setOffset(1700);
    const fromEnd = fixture.range() - fixture.offset();
    stubConversationEndpoint({}, 500);

    await expect(
      crawlChatGptThread({ extractor, timing: FAST, history: new ChatGptHistoryReader() }),
    ).rejects.toThrow();
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(fromEnd).toBeGreaterThan(0);
    expect(fixture.range() - fixture.offset()).toBe(fromEnd);
  });

  it('leaves the replacement workspace at its own scroll position on the same URL', async () => {
    const root = document.documentElement;
    root.setAttribute('data-theme-user-id', 'owner');
    root.setAttribute('data-theme-account-id', 'original');
    const fixture = mountThreadFixture({ turns: makeTurns(6) });
    try {
      const onProgress = () => {
        root.setAttribute('data-theme-account-id', 'other');
        fixture.setOffset(350);
      };
      await expect(crawlChatGptThread({ extractor, timing: FAST, onProgress })).rejects.toThrow(
        'chatgpt_export_conversation_changed',
      );
      expect(fixture.offset()).toBe(350);
    } finally {
      root.removeAttribute('data-theme-user-id');
      root.removeAttribute('data-theme-account-id');
    }
  });

  it('does not apply a late anchor correction to a replacement crawl', async () => {
    const fixture = mountThreadFixture({ turns: makeTurns(6) });
    const first = createScrollView(fixture.main, DEFAULT_CHATGPT_CRAWL_BEHAVIOR);
    const restoring = first.restore(() => true, 5);
    const next = createScrollView(fixture.main, DEFAULT_CHATGPT_CRAWL_BEHAVIOR);
    fixture.setOffset(fixture.range() - 180);
    const owned = fixture.offset();
    await restoring;
    expect(fixture.offset()).toBe(owned);
    await next.restore(() => false, 1);
  });

  it('stops when cancelled', async () => {
    mountThreadFixture({ turns: makeTurns(6) });
    const controller = new AbortController();
    const crawl = crawlChatGptThread({ extractor, signal: controller.signal, timing: FAST });
    controller.abort();

    await expect(crawl).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('stays cancelled when cancelled while it restores the scroll position', async () => {
    const turns = makeTurns(6);
    const fixture = mountThreadFixture({ turns });
    const controller = new AbortController();
    const onProgress = (count: number) => {
      if (count === turns.length) controller.abort();
    };

    await expect(
      crawlChatGptThread({ extractor, signal: controller.signal, timing: FAST, onProgress }),
    ).rejects.toMatchObject({ name: 'AbortError' });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(fixture.offset()).toBe(fixture.range());
  });
});
