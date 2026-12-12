// @vitest-environment-options { "url": "https://chatgpt.com/c/thread" }
import { afterEach, expect, it, vi } from 'vitest';

import { requireBundledSiteAdapter } from '@/features/plugins/catalog/sites';
import { CatalogTimelineAdapter } from '@/features/timeline/adapters/catalog/CatalogTimelineAdapter';
import { CatalogTurnOwnership } from '@/features/timeline/adapters/catalog/CatalogTurnOwnership';
import { TURN_ID_ATTR } from '@/features/timeline/adapters/catalog/turnMerge';

function timeline(id: 'kimi' | 'chatgpt') {
  const { selectors, label } = requireBundledSiteAdapter(id);
  const owner = new CatalogTurnOwnership({ routeId: () => location.href, starId: () => 'test' });
  owner.begin();
  const { turns } = new CatalogTimelineAdapter(
    {
      siteId: id,
      siteLabel: label,
      turnSelector: selectors.userTurn,
      assistantTurnSelector: selectors.assistantTurn,
      thinkingBlockSelector: selectors.thinkingBlock,
      scrollContainerSelector: selectors.scrollContainer,
      replySelector: id === 'chatgpt' ? '[data-dil-source-message-id]' : undefined,
      position: 'right',
      pluginId: 'test',
      coachmarkId: 'test',
    },
    owner,
  );
  turns.observe(() => {});
  return turns;
}

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

it('reads only the changed preview, clones no replies and measures each prompt once per refresh', async () => {
  const count = 50;
  document.body.innerHTML =
    '<div class="segment-user">Outside</div><div class="chat-detail-main">' +
    Array.from(
      { length: count },
      (_, i) =>
        `<div class="segment-user">Q${i}</div><div class="segment-assistant"><aside class="thinking-container">Ignore</aside><p>First</p><button>Copy</button></div>`,
    ).join('') +
    '</div>';
  const turns = timeline('kimi');
  const clone = vi.spyOn(Node.prototype, 'cloneNode');
  const walk = vi.spyOn(document, 'createTreeWalker');
  const rect = vi.spyOn(Element.prototype, 'getBoundingClientRect');
  try {
    const initial = turns.read([]).markers;
    expect(initial).toHaveLength(count);
    expect(initial[0].assistantSummary).toBe('First');
    walk.mockClear();
    rect.mockClear();
    const answer = document.querySelector<HTMLElement>('.segment-assistant:last-child')!;
    answer.querySelector('p')!.firstChild!.nodeValue = 'Other';
    await Promise.resolve();
    let markers = turns.read(initial).markers;
    expect(markers.at(-1)?.assistantSummary).toBe('Other');
    // jsdom also uses element-only walkers internally to evaluate CSS selectors.
    const textWalks = walk.mock.calls.filter(([, mask]) => mask && mask & NodeFilter.SHOW_TEXT);
    expect(textWalks.map(([host]) => host)).toEqual([answer]);
    expect(rect.mock.calls.length).toBeLessThanOrEqual(count + 1);
    answer.querySelector('p')!.classList.add('thinking-container');
    markers = turns.read(markers).markers;
    expect(markers.at(-1)?.assistantSummary).toBe('');
    answer.remove();
    await Promise.resolve();
    answer.innerHTML = '<p>' + 'X'.repeat(5000) + '</p>';
    document.querySelector('.chat-detail-main')!.append(answer);
    expect(turns.read(markers).markers.at(-1)?.assistantSummary).toBe('X'.repeat(600));
    expect(clone).not.toHaveBeenCalled();
  } finally {
    turns.stop();
  }
});

it('discovers nested ChatGPT runs and their prompt in one scoped query', () => {
  document.body.innerHTML =
    '<main data-app-action-timeline-scroll><div data-user-message-bubble>Q</div><div data-chatgpt-selection-message-id><div data-dil-source-message-id>A</div></div><div data-chatgpt-selection-message-id><div data-dil-source-message-id>B</div></div></main>';
  const turns = timeline('chatgpt');
  const scan = vi.spyOn(document.querySelector('main')!, 'querySelectorAll');
  const page = vi.spyOn(document.body, 'querySelectorAll');
  try {
    expect(turns.read([]).markers.map((m) => m.summary)).toEqual(['Q', 'B']);
    expect(page).not.toHaveBeenCalled();
    expect(scan).toHaveBeenCalledTimes(1);
  } finally {
    turns.stop();
  }
});

it('restores a virtualized host immediately, retaining only marker identity and geometry', () => {
  document.body.innerHTML =
    '<main><div class="segment-user">Again</div><div class="segment-user">Again</div></main>';
  const first = document.querySelector<HTMLElement>('.segment-user')!;
  first.setAttribute(TURN_ID_ATTR, 'original');
  const turns = timeline('kimi');
  try {
    const original = turns.read([]).markers;
    first.remove();
    const offscreen = turns.read(original).markers;
    expect(first.getAttribute(TURN_ID_ATTR)).toBe('original');
    expect(offscreen[0].element).not.toBe(first);
    expect(offscreen[0].id).toBe(original[0].id);
    document.querySelector('main')!.prepend(first);
    first.textContent = 'Recycled';
    expect(turns.locate(offscreen[0].id)).toBeNull();
    first.textContent = 'Again';
    expect(turns.locate(offscreen[0].id)).toBe(first);
    const restored = turns.read(offscreen).markers;
    expect(restored.map((m) => m.id)).toEqual(original.map((m) => m.id));
    expect(restored[0].element).toBe(first);
  } finally {
    turns.stop();
  }
  expect(first.getAttribute(TURN_ID_ATTR)).toBe('original');
});

async function withHistory() {
  const owner = new CatalogTurnOwnership({
    routeId: () => location.href,
    starId: () => 'chatgpt:conv:thread',
  });
  owner.begin();
  const { turns } = new CatalogTimelineAdapter(
    {
      siteId: 'chatgpt',
      siteLabel: 'ChatGPT',
      turnSelector: '.prompt',
      replySelector: '.reply',
      conversationIdPattern: '^/c/([^/]+)$',
      position: 'right',
      pluginId: 'test',
      coachmarkId: 'test',
      history: {
        keyAttributes: ['data-key'],
        load: async () =>
          ['one', 'two'].map((key) => ({ key, summary: key, assistantSummary: 'answer' })),
      },
    },
    owner,
  );
  const loaded = new Promise<void>((resolve) => turns.observe(() => resolve()));
  await turns.initialize(new AbortController().signal);
  await loaded;
  return turns;
}

it('never uses a recycled history card to navigate to its previous key', async () => {
  document.body.innerHTML = '<div class="prompt" data-key="one">one</div>';
  const turns = await withHistory();
  try {
    const element = document.querySelector<HTMLElement>('.prompt')!;
    const first = turns.read([]).markers;
    first[0].center = 12;
    element.dataset.key = 'two';
    element.textContent = 'two';
    expect(turns.locate(first[0].id)).toBeNull();
    const second = turns.read(first).markers;
    expect(second[0].element.isConnected).toBe(false);
    expect(second[0].id).toBe(first[0].id);
    expect(second[0].center).toBe(12);
    expect(second[1].element).toBe(element);
    expect(turns.locate(first[0].id)).toBeNull();
  } finally {
    turns.stop();
  }
});

it.each([
  ['pending prompt', '<p class="prompt">New</p>'],
  ['unknown key', '<article data-key="pending"><p class="prompt">New</p></article>'],
  [
    'repeated prompt with a new key',
    '<article data-key="pending"><p class="prompt">one</p></article>',
  ],
  ['later reply', '<p class="reply">First</p><p class="reply">New</p>'],
])(
  'locates a reinserted %s before the next history refresh, rejecting a recycled cell',
  async (_, extra) => {
    document.body.innerHTML = '<main><p class="prompt" data-key="one">one</p>' + extra + '</main>';
    const main = document.querySelector('main')!;
    const host = main.querySelector<HTMLElement>('p:last-child')!;
    const parent = host.parentElement!;
    const summary = host.textContent;
    host.setAttribute(TURN_ID_ATTR, 'original');
    const turns = await withHistory();
    try {
      const initial = turns.read([]).markers;
      expect(initial.map((marker) => marker.summary)).toEqual(['one', summary, 'two']);
      const id = initial[1].id;
      host.remove();
      const offscreen = turns.read(initial).markers;
      expect(host.getAttribute(TURN_ID_ATTR)).toBe('original');
      expect(offscreen[1].id).toBe(id);
      expect(offscreen[1].element).not.toBe(host);
      expect(turns.read(offscreen).markers[1].element).toBe(offscreen[1].element);
      expect(turns.locate(id)).toBeNull();
      const reused = document.createElement('article');
      reused.dataset.key = 'other';
      main.append(reused);
      reused.append(host);
      expect(turns.locate(id)).toBeNull();
      parent.append(host);
      host.hidden = true;
      expect(turns.locate(id)).toBeNull();
      host.hidden = false;
      const role = host.className;
      host.className = role === 'prompt' ? 'reply' : 'prompt';
      expect(turns.locate(id)).toBeNull();
      host.className = role;
      host.textContent = 'Different';
      expect(turns.locate(id)).toBeNull();
      host.textContent = summary;
      expect(turns.locate(id)).toBe(host);
      const restored = turns.read(offscreen).markers;
      expect(restored.map((marker) => marker.id)).toEqual(initial.map((marker) => marker.id));
      expect(restored[1].element).toBe(host);
    } finally {
      turns.stop();
    }
    expect(host.getAttribute(TURN_ID_ATTR)).toBe('original');
  },
);
