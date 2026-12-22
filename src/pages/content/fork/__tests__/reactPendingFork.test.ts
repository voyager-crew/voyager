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

import * as linkFinisher from '../linkFinisher';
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
  stopCore = linkFinisher.startForkLinkFinisher();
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
  document.body.className = '';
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

/** Starts the handoff with a draft saved for this page, and draft saving on. */
async function startWithSavedDraft(mode: 'paste' | 'fileUpload' = 'paste'): Promise<void> {
  const { gvPendingFork } = await vi.mocked(browser.storage.local.get)('gvPendingFork');
  vi.mocked(browser.storage.local.get).mockResolvedValue({
    gvPendingFork: { ...(gvPendingFork as object), mode, filename: 'fork.md' },
    'gvDraft_/app': { content: 'saved draft' },
  });
  vi.mocked(browser.storage.sync.get).mockResolvedValueOnce({ gvDraftAutoSave: true });
  stop = startPendingFork({
    getConversationId: () => null,
    getConversationTitle: () => 'New',
    onLinked: async () => undefined,
  });
  await flush();
}

it('brings in a saved draft that has not been restored yet', async () => {
  await startWithSavedDraft();
  await vi.advanceTimersByTimeAsync(11_000);

  expect(editor.text()).toBe(`saved draft\n\n${markdown}`);
});

it('brings in the draft of the page the composer ends up on', async () => {
  const input = document.querySelector<HTMLElement>('[data-lexical-editor="true"]')!;
  input.setAttribute('contenteditable', 'false');
  vi.mocked(browser.storage.sync.get).mockResolvedValue({ gvDraftAutoSave: true });
  const { gvPendingFork } = await vi.mocked(browser.storage.local.get)('gvPendingFork');
  vi.mocked(browser.storage.local.get).mockResolvedValue({
    gvPendingFork,
    'gvDraft_/u/0/app': { content: 'account draft' },
  });
  stop = startPendingFork({
    getConversationId: () => null,
    getConversationTitle: () => 'New',
    onLinked: async () => undefined,
  });
  await flush();
  history.replaceState({}, '', '/u/0/app');
  input.setAttribute('contenteditable', 'true');
  await vi.advanceTimersByTimeAsync(1000);
  vi.mocked(browser.storage.sync.get).mockResolvedValue({});

  expect(editor.text()).toBe(`account draft\n\n${markdown}`);
});

it('leaves the composer to a saved draft when the fork is a file to upload', async () => {
  await startWithSavedDraft('fileUpload');
  await vi.advanceTimersByTimeAsync(11_000);

  expect(editor.text()).toBe('');
});

it('keeps a personal draft off a page that turns out to be Enterprise', async () => {
  const input = document.querySelector<HTMLElement>('[data-lexical-editor="true"]')!;
  input.setAttribute('contenteditable', 'false');
  await startWithSavedDraft();
  document.body.classList.add('enterprise-shell');
  input.setAttribute('contenteditable', 'true');
  await vi.advanceTimersByTimeAsync(1000);

  expect(editor.text()).toBe(markdown);
});

it('links nothing when the composer refuses the fork', async () => {
  const input = document.querySelector<HTMLElement>('[data-lexical-editor="true"]')!;
  input.addEventListener('beforeinput', (event) => event.stopImmediatePropagation(), true);
  const linked = vi.spyOn(linkFinisher, 'handoffPendingForkLink');
  vi.spyOn(document, 'execCommand').mockReturnValue(false);
  stop = startPendingFork({
    getConversationId: () => null,
    getConversationTitle: () => 'New',
    onLinked: async () => undefined,
  });
  await flush();
  await vi.advanceTimersByTimeAsync(1000);

  expect(editor.text()).toBe('');
  expect(linked).not.toHaveBeenCalled();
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
