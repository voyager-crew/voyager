/**
 * Highlights on Gemini's React web app (#1113). It has no `.conversation-container`, so a turn's
 * server id comes from its reply's `data-model-response-turn-id`, which a streaming reply gets late.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { startSelectionToolbarHost } from '../../selectionToolbar/host';
import {
  chatArticle,
  mountConversation,
  turn,
} from '../../timestamp/__tests__/reactTimestampFixture';
import { buildHighlightAnchor } from '../anchor';
import { highlightClient } from '../client';
import { startHighlightAction } from '../highlightAction';
import { HighlightManager } from '../manager';
import { FakeHighlightClient, published } from './fakeHighlightClient';
import { installConversation, makeRecord, selectText } from './fixtures';

vi.mock('@/core/services/AccountIsolationService', () => ({
  detectAccountContextFromDocument: vi.fn(() => ({ routeUserId: '0', email: null })),
  accountIsolationService: {
    resolveAccountScope: vi.fn(async () => ({
      accountKey: 'route:0',
      accountId: 1,
      routeUserId: '0',
      emailHash: null,
    })),
  },
}));

const FIRST_REPLY = 'r_1111111111111111';
const SECOND_REPLY = 'r_2222222222222222';
const ANSWER = 'Alpha target Omega';

/** Two turns with the same answer text, so only the turn id can tell them apart. */
function mount(...replyIds: (string | null)[]): void {
  mountConversation(
    chatArticle(...replyIds.map((id, index) => turn(`Question ${index + 1}`, id, null))),
  );
  document.querySelectorAll('[data-highlight-to-ask-host] span').forEach((span) => {
    span.textContent = ANSWER;
  });
}

const replyNode = (index: number) =>
  document.querySelectorAll<HTMLElement>('[data-highlight-to-ask-host]')[index];
const answer = (index: number) => replyNode(index).querySelector('span')!;
const marks = () => Array.from(document.querySelectorAll<HTMLElement>('mark.gv-highlight-mark'));
const highlightButton = () =>
  document.querySelector<HTMLElement>(
    '.gv-selection-toolbar:not(.gv-hidden) .gv-highlight-action:not(.gv-hidden)',
  );

/** A highlight saved on the old web app, anchored in its `message-content`. */
function oldWebAppRecord() {
  const response = installConversation(ANSWER);
  return makeRecord(buildHighlightAnchor(response, selectText(response, 'target'))!);
}

async function settle(ms = 250): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms);
}

async function select(root: HTMLElement): Promise<void> {
  window.getSelection()!.removeAllRanges();
  window.getSelection()!.addRange(selectText(root, 'target'));
  document.dispatchEvent(new MouseEvent('mouseup'));
  await settle();
}

describe('highlights on the React web app', () => {
  const stops: Array<() => void> = [];

  beforeEach(() => {
    vi.useFakeTimers();
    window.history.replaceState(null, '', '/app/test');
    Object.defineProperty(Range.prototype, 'getBoundingClientRect', {
      configurable: true,
      value: () => new DOMRect(100, 200, 10, 10),
    });
  });

  afterEach(() => {
    stops.splice(0).forEach((stop) => stop());
    vi.useRealTimers();
    vi.restoreAllMocks();
    Reflect.deleteProperty(Range.prototype, 'getBoundingClientRect');
    window.getSelection()?.removeAllRanges();
    document.body.replaceChildren();
  });

  function startToolbar() {
    vi.spyOn(highlightClient, 'list').mockResolvedValue([]);
    const create = vi
      .spyOn(highlightClient, 'create')
      .mockImplementation(async (_scope, input) => makeRecord(input.anchor, { ...input }));
    stops.push(startSelectionToolbarHost());
    stops.unshift(startHighlightAction({}));
    return create;
  }

  async function startManager(...records: ReturnType<typeof makeRecord>[]) {
    const manager = new HighlightManager(new FakeHighlightClient(records));
    stops.push(() => manager.destroy());
    await manager.init();
    return manager;
  }

  it('offers Highlight for selected reply text and saves it under the reply’s server id', async () => {
    mount(FIRST_REPLY, SECOND_REPLY);
    const create = startToolbar();
    await settle();

    await select(answer(1));
    expect(highlightButton()).not.toBeNull();
    highlightButton()!.click();
    await settle();

    expect(create).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ turnId: 's-2222222222222222' }),
    );
    expect(marks().map((mark) => answer(1).contains(mark))).toEqual([true]);
  });

  it('offers Highlight on a streaming reply only once it has an id', async () => {
    mount(FIRST_REPLY, null);
    startToolbar();
    await settle();

    await select(answer(1));
    expect(highlightButton()).toBeNull();

    replyNode(1).setAttribute('data-model-response-turn-id', SECOND_REPLY);
    await select(answer(1));
    expect(highlightButton()).not.toBeNull();
  });

  it('restores an old web app highlight on its own turn and ticks the timeline there', async () => {
    const record = oldWebAppRecord();
    mount(FIRST_REPLY, SECOND_REPLY);
    const [prompt] = document.querySelectorAll('[data-test-id="user-query"]');
    const [reply] = document.querySelectorAll('[data-test-id="model-response"]');
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
      function (this: HTMLElement) {
        if (this === prompt) return new DOMRect(0, 100, 600, 50);
        if (this === reply) return new DOMRect(0, 160, 600, 340);
        return this.matches('mark') ? new DOMRect(0, 400, 40, 20) : new DOMRect();
      },
    );

    await startManager(record);

    expect(marks().map((mark) => answer(0).contains(mark))).toEqual([true]);
    expect(published().map(({ turnId, progress }) => ({ turnId, progress }))).toEqual([
      { turnId: 's-1111111111111111', progress: 0.75 },
    ]);
  });

  it('places a stored highlight when the reply id arrives after the text', async () => {
    const record = oldWebAppRecord();
    mount(null);
    await startManager(record);
    expect(marks()).toEqual([]);

    replyNode(0).setAttribute('data-model-response-turn-id', FIRST_REPLY);
    await settle();

    expect(marks().map((mark) => mark.textContent)).toEqual(['target']);
    expect(published().map(({ turnId }) => turnId)).toEqual(['s-1111111111111111']);
  });

  it('takes a highlight off a reply node React reuses for another response', async () => {
    const record = oldWebAppRecord();
    mount(FIRST_REPLY);
    await startManager(record);
    expect(marks()).toHaveLength(1);

    replyNode(0).setAttribute('data-model-response-turn-id', SECOND_REPLY);
    await settle();

    expect(marks()).toEqual([]);
    expect(published()).toEqual([]);
  });
});
