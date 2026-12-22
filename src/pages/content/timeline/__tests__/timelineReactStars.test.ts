// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://gemini.google.com/app" }
/**
 * Timeline stars on Gemini's React web app (#1113). It has no `.conversation-container`, so a
 * turn's server id comes from its reply's `data-model-response-turn-id`, which a streaming reply
 * gets late. The rail starts through the plugin host and stars go to the real Saved Library owner.
 */
import { describe, expect, it, vi } from 'vitest';

import {
  chatArticle,
  exchangeList,
  mountConversation,
  turn,
} from '../../timestamp/__tests__/reactTimestampFixture';
import {
  dotFor,
  longPress,
  settle,
  startTimelineOnPage,
  starredDotLabels,
  useTimelinePage,
} from './geminiTimelineHarness';

vi.mock('webextension-polyfill', async () =>
  (await import('./geminiTimelineHarness')).polyfillMock(),
);

const CONVERSATION_ID = 'gemini:conv:abc123';
const LIBRARY_KEY = 'geminiTimelineStarredMessages';
const FIRST = 'Explain monads';
const SECOND = 'Show one in TypeScript';
const FIRST_REPLY = 'r_aaaaaaaaaaaaaaaa';
const SECOND_REPLY = 'r_bbbbbbbbbbbbbbbb';

const mount = (...turns: [prompt: string, replyId: string | null][]) =>
  mountConversation(chatArticle(...turns.map(([prompt, id]) => turn(prompt, id, null))));

const replyNode = (index: number) =>
  document.querySelectorAll<HTMLElement>('[data-highlight-to-ask-host]')[index];

describe('timeline stars on the React web app', () => {
  const ext = useTimelinePage();
  const savedStars = () =>
    ext().read<{ messages: Record<string, Array<{ turnId: string; content: string }>> }>(
      'local',
      LIBRARY_KEY,
    )?.messages[CONVERSATION_ID] ?? [];

  it('long-pressing a dot stars its turn under the reply’s server id', async () => {
    mount([FIRST, FIRST_REPLY], [SECOND, SECOND_REPLY]);
    await startTimelineOnPage();

    await longPress(dotFor(SECOND));
    await settle();

    expect(starredDotLabels()).toEqual([SECOND]);
    expect(savedStars()).toEqual([
      expect.objectContaining({ turnId: 's-bbbbbbbbbbbbbbbb', content: SECOND }),
    ]);
  });

  it('shows a star made on the old web app on the same turn, and removes it', async () => {
    ext().seed('local', {
      [LIBRARY_KEY]: {
        messages: {
          [CONVERSATION_ID]: [
            {
              turnId: 's-aaaaaaaaaaaaaaaa',
              content: FIRST,
              conversationId: CONVERSATION_ID,
              conversationUrl: 'https://gemini.google.com/app/abc123',
              starredAt: 1,
            },
          ],
        },
      },
    });
    mount([FIRST, FIRST_REPLY], [SECOND, SECOND_REPLY]);
    await startTimelineOnPage();
    expect(starredDotLabels()).toEqual([FIRST]);

    await longPress(dotFor(FIRST));
    await settle();

    expect(starredDotLabels()).toEqual([]);
    expect(savedStars()).toEqual([]);
  });

  it('stars a streaming turn only once its reply has an id', async () => {
    mount([FIRST, FIRST_REPLY], [SECOND, null]);
    await startTimelineOnPage();
    await longPress(dotFor(SECOND));
    await settle();
    expect(savedStars()).toEqual([]);

    // Only the attribute changes: no node is added or removed.
    replyNode(1).setAttribute('data-model-response-turn-id', SECOND_REPLY);
    await settle();
    expect(dotFor(SECOND).dataset.targetTurnId).toBe('s-bbbbbbbbbbbbbbbb');

    await longPress(dotFor(SECOND));
    await settle();
    expect(savedStars()).toEqual([
      expect.objectContaining({ turnId: 's-bbbbbbbbbbbbbbbb', content: SECOND }),
    ]);
  });

  it.each(['in the same node', 'in a new node in its place'])(
    'does not hand a turn’s id to the next turn React renders %s',
    async (where) => {
      mount([FIRST, FIRST_REPLY]);
      await startTimelineOnPage();
      await longPress(dotFor(FIRST));
      await settle();
      expect(starredDotLabels()).toEqual([FIRST]);

      if (where === 'in the same node') {
        replyNode(0).removeAttribute('data-model-response-turn-id');
        document.querySelector('[data-testid="user-prompt-content"] p')!.textContent =
          'Another one';
      } else {
        exchangeList().innerHTML = turn('Another one', null, null);
      }
      await settle();

      expect(dotFor('Another one').dataset.targetTurnId).toBe('u-0');
      expect(starredDotLabels()).toEqual([]);
    },
  );

  it('refuses a press on an outdated dot while streaming postpones the rescan', async () => {
    mount([FIRST, FIRST_REPLY]);
    await startTimelineOnPage();
    const dot = dotFor(FIRST);

    replyNode(0).removeAttribute('data-model-response-turn-id');
    document.querySelector('[data-testid="user-prompt-content"] p')!.textContent = 'Another one';
    dot.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
    for (let token = 0; token < 8; token++) {
      replyNode(0).append(document.createElement('p'));
      await settle(100);
    }
    window.dispatchEvent(new MouseEvent('pointerup'));
    expect(dot.dataset.targetTurnId).toBe('s-aaaaaaaaaaaaaaaa');
    await settle();

    expect(savedStars()).toEqual([]);
  });
});
