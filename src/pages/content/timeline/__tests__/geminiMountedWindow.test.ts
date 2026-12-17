// @vitest-environment-options { "url": "https://gemini.google.com/u/0/app/abc" }
import { afterEach, expect, it, vi } from 'vitest';

import { createGeminiConversationReader } from '@/core/gemini/conversationReader';
import { readGeminiContentTurns } from '@/core/gemini/conversationTurns';
import { getBundledGeminiTurnView } from '@/core/gemini/selectors';

import { GeminiTimelineTurnSource } from '../GeminiTimelineTurnSource';

let timeline: GeminiTimelineTurnSource;
afterEach(() => {
  timeline.stop();
  vi.restoreAllMocks();
  localStorage.clear();
  document.body.replaceChildren();
});

function exchange(id: string, question: string, answer: string): string {
  return `<div class="conversation-container" id="${id}">
     <user-query><user-query-content><div class="user-query-container">
       <div class="user-query-bubble-with-background"><p class="query-text-line">${question}</p></div>
     </div></user-query-content></user-query>
     <model-response><message-content>${answer}</message-content></model-response>
   </div>`;
}

it('releases a detached root even when its replacement has no turns yet', async () => {
  document.body.innerHTML = `<main>${exchange('aaaaaaaa', 'Old', 'Reply')}</main>`;
  timeline = new GeminiTimelineTurnSource(false);
  await timeline.initialize(new AbortController().signal);
  const old = timeline.root!;
  const changed = vi.fn();
  timeline.observe(changed);
  document.body.append(document.createElement('aside'));
  await Promise.resolve();
  expect(changed).not.toHaveBeenCalled();
  document.body.innerHTML = '<main></main>';
  await Promise.resolve();
  expect(changed).toHaveBeenCalledTimes(1);
  expect(timeline.refresh()).toBe(false);
  expect(timeline.root).not.toBe(old);
  expect(timeline.root?.isConnected).toBe(true);
  changed.mockClear();
  old.append(document.createElement('div'));
  await Promise.resolve();
  expect(changed).not.toHaveBeenCalled();
  document.querySelector('main')!.innerHTML = exchange('bbbbbbbb', 'New', 'Reply');
  expect(timeline.refresh()).toBe(true);
  expect(timeline.anchor?.textContent?.trim()).toBe('New');
});

it('anchors, counts and observes only the active Gemini thread after a cached main is restored', async () => {
  document.body.innerHTML = `
    <main hidden><infinite-scroller class="chat-history" id="cached">${exchange('aaaaaaaa', 'Cached', 'Old')}</infinite-scroller></main>
    <main><infinite-scroller class="chat-history" id="current">
      <dialog open>${exchange('bbbbbbbb', 'Editor copy', 'Edited')}</dialog>
      <section class="gv-panel">${exchange('cccccccc', 'Preview', 'Copied')}</section>
      <div aria-hidden="true">${exchange('dddddddd', 'Hidden', 'Stale')}</div>
      <div style="visibility:hidden">${exchange('eeeeeeee', 'Invisible', 'Stale')}</div>
      ${exchange('ffffffff', 'Live', 'New')}
    </infinite-scroller></main>`;
  const reader = createGeminiConversationReader();
  timeline = new GeminiTimelineTurnSource(false);
  expect(await timeline.initialize(new AbortController().signal)).toBe(true);
  const mounted = timeline.read([]);
  expect(timeline.root).toBe(document.getElementById('current')?.closest('main'));
  expect(reader.read().root).toBe(document.getElementById('current'));
  expect(timeline.anchor).toBe(mounted.markers[0].element);
  const collected = readGeminiContentTurns(getBundledGeminiTurnView(), document);
  expect(collected.users).toHaveLength(1);
  expect(collected.users[0].contains(timeline.anchor)).toBe(true);
  expect(collected.assistants).toEqual([reader.read().messages[1].host]);
  expect(timeline.count()).toBe(1);
  expect(mounted).toMatchObject({
    mountedCount: 1,
    markers: [{ id: 's-ffffffff', summary: 'Live', assistantSummary: 'New' }],
  });
  expect(document.querySelectorAll('[data-turn-id]')).toHaveLength(1);
  const changed = vi.fn();
  timeline.observe(changed);
  const [cached, current] = document.querySelectorAll('main');
  current.hidden = true;
  cached.hidden = false;
  expect(timeline.refresh()).toBe(true);
  expect(timeline.root).toBe(document.getElementById('cached')?.closest('main'));
  expect(reader.read().root).toBe(document.getElementById('cached'));
  expect(timeline.anchor?.textContent).toBe('Cached');
  expect(timeline.read(mounted.markers).markers.map((turn) => turn.assistantSummary)).toEqual([
    'Old',
  ]);
  const active = document.getElementById('cached')!;
  active.insertAdjacentHTML('beforeend', exchange('12345678', 'Next', 'Later'));
  await Promise.resolve();
  expect(changed).toHaveBeenCalledTimes(1);
  expect(timeline.count()).toBe(2);
});

it('keeps first-match priority local to the visible React window when an older Angular chat is cached', async () => {
  document.body.innerHTML = `
    <main style="display:none">${exchange('aaaaaaaa', 'Old', 'Unrelated')}</main>
    <main><div data-chat-scrollport><article>
      <section data-test-id="user-query"><div data-testid="user-prompt-content"><p>Pending</p></div></section>
    </article><article>
      <section data-test-id="model-response">Orphan</section>
    </article></div></main>`;
  timeline = new GeminiTimelineTurnSource(false);
  expect(await timeline.initialize(new AbortController().signal)).toBe(true);
  expect(timeline.root).toBe(document.querySelector('[data-chat-scrollport]')?.closest('main'));
  expect(timeline.anchor?.textContent).toBe('Pending');
  expect(timeline.read([]).markers).toMatchObject([{ summary: 'Pending', assistantSummary: '' }]);
  expect(localStorage.getItem('geminiTimelineUserTurnSelectorAuto')).toBe(
    'section[data-test-id="user-query"]',
  );
});

it('counts sibling prompts beyond the initial parent without counting an inactive conversation', async () => {
  document.body.innerHTML = `<main hidden><article data-turn="user">Cached</article></main>
    <main id="live"><section><article data-turn="user">One</article></section></main>`;
  timeline = new GeminiTimelineTurnSource(false);
  await timeline.initialize(new AbortController().signal);
  const live = document.getElementById('live')!;
  expect(timeline.root).toBe(live.firstElementChild);
  live.insertAdjacentHTML(
    'beforeend',
    '<section><article data-turn="user">Two</article></section>',
  );
  expect(timeline.count()).toBe(2);
  expect(timeline.refresh()).toBe(true);
  expect(timeline.root).toBe(live);
  expect(timeline.read([]).markers.map((turn) => turn.summary)).toEqual(['One', 'Two']);
});

it('bounds a long answer without reading its full text and only rebuilds changed previews', async () => {
  const prefix = 'a'.repeat(599);
  document.body.innerHTML = `<main>
    ${exchange('aaaaaaaa', 'First', prefix + '🚀' + 'b'.repeat(100_000))}
    ${exchange('bbbbbbbb', 'Next', '<span>Draft</span>')}
  </main>`;
  timeline = new GeminiTimelineTurnSource(false);
  await timeline.initialize(new AbortController().signal);
  const [first, next] = document.querySelectorAll<HTMLElement>('model-response');
  const content = vi.spyOn(first, 'textContent', 'get');
  const query = vi.spyOn(first, 'querySelector');
  const span = next.querySelector('span')!;
  const initial = timeline.read([]).markers;
  expect(initial[0].assistantSummary).toBe(prefix);
  expect(initial[1].assistantSummary).toBe('Draft');
  const before = query.mock.calls.length;
  // Synchronous same-length edits can precede delivery of mutation records.
  span.firstChild!.nodeValue = 'Final';
  expect(timeline.read(initial).markers[1].assistantSummary).toBe('Final');
  span.setAttribute('role', 'button');
  await Promise.resolve();
  expect(timeline.read(initial).markers[1].assistantSummary).toBe('');
  next.querySelector('message-content')!.innerHTML =
    '<mark class="gv-highlight-mark" role="button">Marked</mark><button>Copy</button>';
  expect(timeline.read(initial).markers[1].assistantSummary).toBe('Marked');
  expect(content).not.toHaveBeenCalled();
  expect(query).toHaveBeenCalledTimes(before);
});

it('refreshes a reused detached host and in-place changes to prompt metadata', async () => {
  document.body.innerHTML = `<main>${exchange('aaaaaaaa', '<span data-user-latex-original="x">formula</span>', 'Before')}</main>`;
  timeline = new GeminiTimelineTurnSource(false);
  await timeline.initialize(new AbortController().signal);
  const initial = timeline.read([]).markers;
  expect(initial[0]).toMatchObject({ summary: 'x', assistantSummary: 'Before' });
  const reply = document.querySelector('model-response')!;
  const parent = reply.parentElement!;
  reply.remove();
  await Promise.resolve();
  reply.querySelector('message-content')!.textContent = 'After';
  parent.append(reply);
  document.querySelector('span')!.setAttribute('data-user-latex-original', 'y');
  expect(timeline.read(initial).markers[0]).toMatchObject({
    summary: 'y',
    assistantSummary: 'After',
  });
});

it('updates only affected Gemini previews when visibility changes without a text mutation', async () => {
  document.body.innerHTML = `<main>
    ${exchange('aaaaaaaa', 'First', 'Unchanged')}
    ${exchange('bbbbbbbb', 'Question <em>detail</em>', 'Reply <span>detail</span>')}
  </main>`;
  timeline = new GeminiTimelineTurnSource(false);
  await timeline.initialize(new AbortController().signal);
  const changed = vi.fn();
  timeline.observe(changed);
  const first = document.querySelector('model-response')!;
  const [prompt, reply] = document.querySelectorAll<HTMLElement>('em,span');
  const initial = timeline.read([]).markers;
  expect(initial[1]).toMatchObject({
    summary: 'Question detail',
    assistantSummary: 'Reply detail',
  });
  const query = vi.spyOn(first, 'querySelector');
  prompt.hidden = true;
  reply.style.display = 'none';
  await Promise.resolve();
  expect(changed).toHaveBeenCalledTimes(1);
  expect(timeline.read(initial).markers[1]).toMatchObject({
    id: initial[1].id,
    summary: 'Question',
    assistantSummary: 'Reply',
  });
  prompt.hidden = false;
  reply.style.display = '';
  expect(timeline.read(initial).markers[1].assistantSummary).toBe('Reply detail');
  prompt.setAttribute('aria-hidden', 'true');
  reply.style.visibility = 'hidden';
  expect(timeline.read(initial).markers[1]).toMatchObject({
    id: initial[1].id,
    summary: 'Question',
    assistantSummary: 'Reply',
  });
  prompt.removeAttribute('aria-hidden');
  reply.style.visibility = 'visible';
  expect(timeline.read(initial).markers[1]).toMatchObject({
    id: initial[1].id,
    summary: 'Question detail',
    assistantSummary: 'Reply detail',
  });
  changed.mockClear();
  reply.style.transform = 'translateY(10px)';
  await Promise.resolve();
  expect(changed).not.toHaveBeenCalled();
  expect(query).not.toHaveBeenCalled();
});

it('ignores hidden image labels and hidden preferred answer containers', async () => {
  document.body.innerHTML = `<main>${exchange('aaaaaaaa', '<span hidden><img alt="Cached"></span><img alt="Visible">', 'Cached')}</main>`;
  const answer = document.querySelector('model-response')!;
  answer.innerHTML =
    '<div aria-hidden="true"><message-content>Cached</message-content></div><message-content>Visible</message-content>';
  timeline = new GeminiTimelineTurnSource(false);
  await timeline.initialize(new AbortController().signal);
  const initial = timeline.read([]).markers;
  expect(initial[0]).toMatchObject({ summary: 'Visible', assistantSummary: 'Visible' });
  answer.firstElementChild!.removeAttribute('aria-hidden');
  document.querySelector('span')!.hidden = false;
  expect(timeline.read(initial).markers[0]).toMatchObject({
    id: initial[0].id,
    summary: 'Cached',
    assistantSummary: 'Cached',
  });
});

it('keeps a visible prompt line selected by the user, excluding hidden ancestors', async () => {
  localStorage.setItem('geminiTimelineUserTurnSelector', '.query-text-line');
  document.body.innerHTML = `<main>${exchange('aaaaaaaa', 'One', 'Reply')}${exchange('bbbbbbbb', 'Two', 'Reply')}<section aria-hidden="true">${exchange('cccccccc', 'Copy', 'Reply')}</section></main>`;
  document.querySelectorAll('p')[1].setAttribute('aria-hidden', 'true');
  timeline = new GeminiTimelineTurnSource(false);
  await timeline.initialize(new AbortController().signal);
  expect(timeline.read([]).markers.map((m) => m.summary)).toEqual(['One', 'Two']);
});

it('observes reveals and follows a newly active main while the old one remains mounted', async () => {
  document.body.innerHTML = `<main>${exchange('aaaaaaaa', 'One', 'Reply')}<section hidden>${exchange('bbbbbbbb', 'Two', 'Reply')}</section></main>`;
  timeline = new GeminiTimelineTurnSource(false);
  await timeline.initialize(new AbortController().signal);
  const changed = vi.fn();
  timeline.observe(changed);
  const initial = timeline.read([]).markers;
  expect(initial).toHaveLength(1);
  document.querySelector('section')!.hidden = false;
  await Promise.resolve();
  expect(changed).toHaveBeenCalled();
  const revealed = timeline.read(initial).markers;
  expect(revealed.map((m) => m.summary)).toEqual(['One', 'Two']);
  changed.mockClear();
  document.querySelector('main')!.style.display = 'none';
  document.body.insertAdjacentHTML(
    'beforeend',
    `<main>${exchange('cccccccc', 'Three', 'Reply')}</main>`,
  );
  await Promise.resolve();
  expect(changed).toHaveBeenCalled();
  expect(timeline.read(revealed).markers.map((m) => m.summary)).toEqual(['Three']);
});

it('watches an empty replacement main before the history batch arrives', async () => {
  document.body.innerHTML = `<main>${exchange('aaaaaaaa', 'Old', 'Reply')}</main>`;
  timeline = new GeminiTimelineTurnSource(false);
  await timeline.initialize(new AbortController().signal);
  const changed = vi.fn();
  timeline.observe(changed);
  document.querySelector('main')!.style.display = 'none';
  const current = document.body.appendChild(document.createElement('main'));
  await Promise.resolve();
  expect(timeline.refresh()).toBe(false);
  expect(timeline.root).toBe(current);
  changed.mockClear();
  current.innerHTML = exchange('bbbbbbbb', 'Restored', 'Reply');
  await Promise.resolve();
  expect(changed).toHaveBeenCalledOnce();
});

it('ignores cosmetic classes on the shell and turns but tracks a class hiding a prompt', async () => {
  document.body.innerHTML = `<style>.filtered-out {display:none}</style><main>${exchange('aaaaaaaa', 'One', 'Reply')}${exchange('bbbbbbbb', 'Two', 'Reply')}</main>`;
  timeline = new GeminiTimelineTurnSource(false);
  await timeline.initialize(new AbortController().signal);
  const changed = vi.fn();
  timeline.observe(changed);
  const initial = timeline.read([]).markers;
  const row = document.getElementById('aaaaaaaa')!;
  const reply = document.querySelector('model-response')!;
  const query = vi.spyOn(reply, 'querySelector');
  document.querySelector('main')!.classList.add('streaming-active');
  row.classList.add('highlighted');
  row.querySelector('user-query')!.classList.add('focus-ring');
  await Promise.resolve();
  expect(changed).not.toHaveBeenCalled();
  reply.classList.add('streaming');
  await Promise.resolve();
  expect(query).not.toHaveBeenCalled();
  changed.mockClear();
  row.classList.add('filtered-out');
  await Promise.resolve();
  expect(changed).toHaveBeenCalled();
  const hidden = timeline.read(initial).markers;
  expect(hidden.map((m) => m.summary)).toEqual(['Two']);
  changed.mockClear();
  row.classList.remove('filtered-out');
  await Promise.resolve();
  expect(changed).toHaveBeenCalled();
  expect(timeline.read(hidden).markers).toHaveLength(2);
});
