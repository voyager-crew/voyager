// @vitest-environment-options { "url": "https://gemini.google.com/app" }
/**
 * Draft restore on the new Gemini web app (#1113): the saved draft must come back into the
 * React composer, which is a Lexical editor in `[data-chat-composer-dock]`.
 */
import { type Mock, afterEach, beforeEach, expect, it, vi } from 'vitest';

import { requireBundledSiteAdapter } from '@/features/plugins/catalog/sites';
import { PluginScope } from '@/features/plugins/runtime/pluginScope';
import { draftSavePrimitive } from '@/features/plugins/verbs/draftSave';
import { mountFakeLexical } from '@/tests/fakeLexical';

const adapter = requireBundledSiteAdapter('gemini');
const KEY = 'gvDraft_/app';
let records: Record<string, unknown>;
let scope: PluginScope;
let editor: ReturnType<typeof mountFakeLexical>;

beforeEach(() => {
  vi.useFakeTimers();
  records = {
    [KEY]: {
      content: 'first line\nsecond line',
      timestamp: Date.now(),
      path: '/app',
    },
  };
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
  (chrome.storage.local.get as unknown as Mock).mockImplementation(
    (keys: string | null, callback?: (value: Record<string, unknown>) => void) => {
      const result = keys === null ? { ...records } : { [keys]: records[keys] };
      callback?.(result);
      return Promise.resolve(result);
    },
  );
  (chrome.storage.local.set as unknown as Mock).mockImplementation(
    (items: Record<string, unknown>, callback?: () => void) => {
      Object.assign(records, items);
      callback?.();
      return Promise.resolve();
    },
  );
  (chrome.storage.local.remove as unknown as Mock).mockImplementation(
    (keys: string | string[], callback?: () => void) => {
      for (const key of Array.isArray(keys) ? keys : [keys]) delete records[key];
      callback?.();
      return Promise.resolve();
    },
  );
  scope = new PluginScope();
});

function activate(): void {
  void draftSavePrimitive.activate(
    scope,
    {},
    {
      pluginId: 'local.test.draft',
      settings: {},
      adapter,
      doc: document,
      setTargetCounter: () => {},
    },
  );
}

afterEach(async () => {
  await scope.dispose();
  editor.restore();
  Reflect.deleteProperty(document, 'execCommand');
  vi.restoreAllMocks();
  vi.useRealTimers();
  document.body.replaceChildren();
});

it('puts the saved draft back into the React composer and keeps it saved', async () => {
  activate();
  // The restore writes at once, then once per 500 ms while it has not settled; a save follows
  // one second after the composer's last input event.
  await vi.advanceTimersByTimeAsync(1000);

  expect(editor.text()).toBe('first line\nsecond line');
  expect(records[KEY]).toMatchObject({ content: 'first line\nsecond line' });
});

it('tries again when the composer cannot be edited yet', async () => {
  const input = document.querySelector<HTMLElement>('[data-lexical-editor="true"]')!;
  input.setAttribute('contenteditable', 'false');
  activate();
  await vi.advanceTimersByTimeAsync(700);
  expect(editor.text()).toBe('');
  input.setAttribute('contenteditable', 'true');
  await vi.advanceTimersByTimeAsync(1000);

  expect(editor.text()).toBe('first line\nsecond line');
});
