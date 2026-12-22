// @vitest-environment-options { "url": "https://gemini.google.com/app" }
/**
 * Fork, "paste into a new chat", on the new Gemini web app (#1113).
 *
 * The destination is the React new-chat page: its composer is a Lexical editor in
 * `[data-chat-composer-dock]`, and the page has no `rich-textarea`.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import browser from 'webextension-polyfill';

import { mountFakeLexical } from '@/tests/fakeLexical';

import { startForkLinkFinisher } from '../linkFinisher';
import { startPendingFork } from '../pendingFork';

vi.mock('webextension-polyfill', () => ({
  default: {
    storage: {
      local: { get: vi.fn(), remove: vi.fn().mockResolvedValue(undefined) },
      sync: { get: vi.fn().mockResolvedValue({}) },
    },
  },
}));

const markdown = '# Source\n\nThe original conversation';
const flush = async () => {
  for (let n = 0; n < 8; n++) await Promise.resolve();
};

let stop = () => {};
let stopCore = () => {};
let editor: ReturnType<typeof mountFakeLexical>;

beforeEach(() => {
  vi.useFakeTimers();
  history.replaceState({}, '', '/app');
  stopCore = startForkLinkFinisher();
  // The React new-chat page: only the composer dock, as in the suite's React fixtures.
  document.body.innerHTML =
    '<div data-chat-container><div data-chat-composer-dock><form>' +
    '<div role="textbox" data-test-id="prompt-input" data-lexical-editor="true" contenteditable="true"><p><br></p></div>' +
    '</form></div></div>';
  const input = document.querySelector<HTMLElement>('[data-lexical-editor="true"]')!;
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
    new DOMRect(0, 0, 600, 24),
  );
  editor = mountFakeLexical(input, '');
  // The browser's insertText: replace the selection, fire `input` only, report success.
  Object.defineProperty(document, 'execCommand', {
    configurable: true,
    value: vi.fn((command: string, _ui?: boolean, value?: string) => {
      if (command !== 'insertText') return false;
      const selection = document.getSelection()!;
      const range = selection.getRangeAt(0);
      range.deleteContents();
      range.insertNode(document.createTextNode(value ?? ''));
      input.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    }),
  });
  vi.mocked(browser.storage.local.get).mockResolvedValue({
    gvPendingFork: {
      sourceConversationId: 'source',
      sourceTurnId: 's-1111111111111111',
      sourceUrl: 'https://gemini.google.com/app/source',
      sourceTitle: 'Source',
      forkGroupId: 'group',
      sourceForkIndex: 0,
      nextForkIndex: 1,
      markdown,
      mode: 'paste',
      createdAt: Date.now(),
    },
  });
});

afterEach(() => {
  stop();
  stopCore();
  editor.restore();
  Reflect.deleteProperty(document, 'execCommand');
  vi.restoreAllMocks();
  vi.clearAllTimers();
  vi.useRealTimers();
  document.body.replaceChildren();
});

it('pastes the forked conversation into the React composer of the new chat', async () => {
  stop = startPendingFork({
    getConversationId: () => null,
    getConversationTitle: () => 'New',
    onLinked: async () => undefined,
  });
  await flush();
  // The composer wait polls for ten seconds before it gives up.
  await vi.advanceTimersByTimeAsync(11_000);

  expect(editor.text()).toBe(markdown);
});

it('keeps a draft that reached the composer first', async () => {
  const input = document.querySelector<HTMLElement>('[data-lexical-editor="true"]')!;
  editor.restore();
  editor = mountFakeLexical(input, 'my draft');
  stop = startPendingFork({
    getConversationId: () => null,
    getConversationTitle: () => 'New',
    onLinked: async () => undefined,
  });
  await flush();
  await vi.advanceTimersByTimeAsync(11_000);

  expect(editor.text()).toBe(`my draft\n\n${markdown}`);
});

it('brings in a saved draft that has not been restored yet', async () => {
  const handoff = await vi.mocked(browser.storage.local.get)('gvPendingFork');
  vi.mocked(browser.storage.local.get).mockResolvedValue({
    ...handoff,
    'gvDraft_/app': { content: 'saved draft' },
  });
  vi.mocked(browser.storage.sync.get).mockResolvedValueOnce({ gvDraftAutoSave: true });
  stop = startPendingFork({
    getConversationId: () => null,
    getConversationTitle: () => 'New',
    onLinked: async () => undefined,
  });
  await flush();
  await vi.advanceTimersByTimeAsync(11_000);

  expect(editor.text()).toBe(`saved draft\n\n${markdown}`);
});

it('waits for a composer that is drawn before it can be edited', async () => {
  const input = document.querySelector<HTMLElement>('[data-lexical-editor="true"]')!;
  input.setAttribute('contenteditable', 'false');
  stop = startPendingFork({
    getConversationId: () => null,
    getConversationTitle: () => 'New',
    onLinked: async () => undefined,
  });
  await flush();
  await vi.advanceTimersByTimeAsync(300);
  expect(editor.text()).toBe('');
  input.setAttribute('contenteditable', 'true');
  await vi.advanceTimersByTimeAsync(1000);

  expect(editor.text()).toBe(markdown);
});
