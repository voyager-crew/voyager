// @vitest-environment-options { "url": "https://chatgpt.com/c/trial" }
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { CatalogTimelineAdapter } from './CatalogTimelineAdapter';
import { CatalogTurnOwnership } from './CatalogTurnOwnership';

let turns: CatalogTimelineAdapter['turns'];
let prompt: HTMLElement;

beforeEach(async () => {
  const owner = new CatalogTurnOwnership({
    routeId: () => location.href,
    starId: () => 'chatgpt:conv:trial',
  });
  owner.begin();
  document.body.innerHTML = `<main><p class="prompt" data-key="saved">saved</p>
 <div class="answer"></div><section><p class="prompt" id="new">new prompt</p></section></main>`;
  prompt = document.getElementById('new')!;
  const config = {
    siteId: 'chatgpt',
    siteLabel: 'ChatGPT',
    turnSelector: '.prompt',
    scrollContainerSelector: 'main',
    assistantTurnSelector: '.answer',
    thinkingBlockSelector: '.thinking',
    conversationIdPattern: '^/c/([^/]+)$',
    position: 'right',
    pluginId: 'test',
    coachmarkId: 'test',
    history: {
      keyAttributes: ['data-key'],
      load: async () => [{ key: 'saved', summary: 'saved', assistantSummary: 'history answer' }],
    },
  } as const;
  turns = new CatalogTimelineAdapter(config, owner).turns;
  await turns.initialize(new AbortController().signal);
  await vi.waitFor(() => expect(turns.read([]).markers[0].navigationKey).toBe('saved'));
});
afterEach(() => {
  turns.stop();
  document.body.replaceChildren();
});

it.each(['hidden', 'aria-hidden', 'style', 'class'])(
  'removes a connected extra under %s and restores it on show',
  (attribute) => {
    const style = document.createElement('style');
    style.textContent = '.hidden { display:none }';
    document.body.append(style);
    const first = turns.read([]).markers;
    expect(first).toHaveLength(2);
    const section = prompt.parentElement!;
    const refresh = vi.fn();
    turns.observe(refresh);
    section.setAttribute(
      attribute,
      attribute === 'style' ? 'visibility:hidden' : attribute === 'class' ? 'hidden' : 'true',
    );
    return Promise.resolve().then(() => {
      expect(refresh).toHaveBeenCalled();
      const hidden = turns.read(first);
      expect(hidden.mountedCount).toBe(1);
      expect(hidden.markers.map((m) => m.summary)).toEqual(['saved']);
      section.removeAttribute(attribute);
      const shown = turns.read(hidden.markers);
      expect(shown.markers[1].id).toBe(first[1].id);
      expect(turns.locate?.(shown.markers[1].id)).toBe(prompt);
    });
  },
);

it.each(['aria-hidden="true"', 'style="visibility:hidden"', 'style="display:none"'])(
  'skips an earlier cached scroller with %s',
  (attribute) => {
    const current = document.querySelector('main')!;
    current.insertAdjacentHTML(
      'beforebegin',
      `<main ${attribute}><p class="prompt">old</p></main>`,
    );
    expect(turns.anchor).toBe(current.querySelector('.prompt'));
    expect(turns.viewport(prompt)).toBe(current);
    expect(turns.read([]).mountedCount).toBe(2);
  },
);

it('keeps the visible chat under a modal while skipping cached scrollers and hidden turns', () => {
  const current = document.querySelector('main')!;
  const app = document.createElement('div');
  app.innerHTML = '<main aria-hidden="true"><p class="prompt">cached</p></main>';
  document.body.append(app);
  app.append(current);
  app.setAttribute('aria-hidden', 'true');
  app.setAttribute('data-aria-hidden', 'true');
  document.body.insertAdjacentHTML('beforeend', '<div role="dialog"></div>');
  expect(turns.viewport(prompt)).toBe(current);
  expect(turns.anchor).toBe(current.querySelector('.prompt'));
  const visible = turns.read([]);
  expect(visible.mountedCount).toBe(2);
  expect(turns.locate?.(visible.markers[1].id)).toBe(prompt);
  prompt.setAttribute('aria-hidden', 'true');
  expect(turns.read(visible.markers).mountedCount).toBe(1);
  app.style.visibility = 'hidden';
  expect(turns.read([]).mountedCount).toBe(0);
});

it('keeps the history preview until a visible answer replaces it', () => {
  const answer = document.querySelector('.answer')!;
  const empty = turns.read([]).markers;
  expect(empty[0].assistantSummary).toBe('history answer');
  answer.innerHTML = '<span class="thinking">private</span>';
  expect(turns.read(empty).markers[0].assistantSummary).toBe('history answer');
  answer.textContent = 'complete answer';
  expect(turns.read(empty).markers[0].assistantSummary).toBe('complete answer');
});
