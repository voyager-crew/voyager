// @vitest-environment-options { "url": "https://grok.com/" }
import { afterEach, expect, it, vi } from 'vitest';

import { createMemoryStorage } from '@/tests/memoryStorage';

import { requireBundledSiteAdapter } from '../../catalog/sites';
import { PluginScope } from '../../runtime/pluginScope';
import { draftSavePrimitive } from './index';
import { DRAFT_RESTORE_DELAY_MS, DRAFT_SAVE_DEBOUNCE_MS } from './session';

const id = '01234567-89ab-cdef-0123-456789abcdef';
const editor = `<form><div data-testid="chat-input">
  <div data-query-bar-editor role="textbox" contenteditable="true"><p><br></p></div>
</div><button type="submit" data-testid="chat-submit"></button></form>`;

const originalStorage = chrome.storage;
let scope: PluginScope;

afterEach(async () => {
  await scope.dispose();
  chrome.storage = originalStorage;
  Reflect.deleteProperty(document, 'execCommand');
  document.body.replaceChildren();
  history.replaceState({}, '', '/');
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it.each([
  { name: 'tool', path: '/imagine', markup: editor },
  { name: 'reply', path: '/', markup: `<div data-testid="user-message">${editor}</div>` },
  { name: 'ambiguous', path: '/', markup: editor + editor },
  { name: 'chat', path: '/c/' + id, markup: editor },
  { name: 'home', path: '/', markup: editor },
])('keeps Grok drafts on their own chat editor ($name)', async ({ name, path, markup }) => {
  scope = new PluginScope();
  vi.useFakeTimers();
  const { api, values } = createMemoryStorage();
  chrome.storage = api;
  values.local.set('gvDraft:grok:new', { content: 'Home', path: 'new', timestamp: Date.now() });
  history.replaceState({}, '', path);
  document.body.innerHTML = markup;
  const fields = Array.from(document.querySelectorAll<HTMLElement>('[data-query-bar-editor]'));
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
    new DOMRect(0, 0, 400, 40),
  );
  // jsdom does not perform the native text insertion used to restore a rich editor.
  document.execCommand = (command, _ui, value) => {
    const field = fields.find((candidate) =>
      candidate.contains(getSelection()?.anchorNode ?? null),
    );
    if (!field || command !== 'insertText') return false;
    field.textContent = value ?? '';
    return true;
  };
  void draftSavePrimitive.activate(
    scope,
    {},
    {
      doc: document,
      adapter: requireBundledSiteAdapter('grok'),
      pluginId: 'test',
      settings: {},
      setTargetCounter: () => {},
    },
  );
  await vi.advanceTimersByTimeAsync(DRAFT_RESTORE_DELAY_MS * 2);
  for (const field of fields) expect(field.textContent).toBe(name === 'home' ? 'Home' : '');
  fields[0].textContent = 'Typed here';
  fields[0].dispatchEvent(new Event('input', { bubbles: true }));
  await vi.advanceTimersByTimeAsync(DRAFT_SAVE_DEBOUNCE_MS);
  expect(values.local.get('gvDraft:grok:new')).toMatchObject({
    content: name === 'home' ? 'Typed here' : 'Home',
  });
  const chat = values.local.get('gvDraft:grok:conv:' + id);
  if (name === 'chat') expect(chat).toMatchObject({ content: 'Typed here' });
  else expect(chat).toBeUndefined();
});
