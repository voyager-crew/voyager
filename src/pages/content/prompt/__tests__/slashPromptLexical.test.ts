// @vitest-environment-options { "url": "https://gemini.google.com/app/abc" }
/**
 * Slash prompts in Gemini's React composer, a Lexical editor that reverts DOM
 * edits it did not make: a placed token used to come back as an empty composer.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { insertLexicalText } from '@/core/services/composer/lexical';
import type { PromptItem } from '@/core/types/sync';
import { mountFakeLexical } from '@/tests/fakeLexical';

import { voyagerPanelOpener } from '../../panelShell/opener';
import { runSlashAction } from '../slashActions';
import { getPromptQuery } from '../slashComposerText';
import { readPromptQuery } from '../slashLexical';
import { startPromptSlashCommand } from '../slashPrompt';
import { completeQuery } from '../slashTokenEditing';
import { prompts, setRect, withQueryRect } from './slashPromptTestHarness';

const items: PromptItem[] = [
  ...prompts,
  { id: 'lines', name: 'Lines', text: 'one\n\ntwo', tags: [], createdAt: 4 },
  {
    id: 'filled',
    name: 'Filled',
    text: 'Write about {{topic}}',
    tags: [],
    createdAt: 5,
  },
];

let editor: ReturnType<typeof mountFakeLexical>;
let input: HTMLElement;
let controller: { destroy: () => void } | null = null;

const flush = async () => {
  for (let n = 0; n < 4; n++) await Promise.resolve();
};
const menuOpen = () => !document.getElementById('gv-pm-slash-root')!.hidden;
const press = (key: string) => {
  const event = new KeyboardEvent('keydown', {
    key,
    bubbles: true,
    cancelable: true,
  });
  input.dispatchEvent(event);
  return event;
};

/** The composer holding `text`, with the caret at `caret`, as if the reader had just typed. */
function type(text: string, caret = text.length, saved = items): void {
  document.body.innerHTML =
    '<div data-chat-composer-dock><form><div role="textbox" data-test-id="prompt-input" contenteditable="true"></div></form></div>';
  input = document.querySelector<HTMLElement>('[role="textbox"]')!;
  editor = mountFakeLexical(input, text);
  setRect(input);
  input.focus();
  controller = startPromptSlashCommand({
    scheme: () => 'light',
    initialItems: saved,
  });
  document.getSelection()!.collapse(input.querySelector('span')!.firstChild, caret);
  input.dispatchEvent(new Event('focusin', { bubbles: true }));
}

/** The menu opens on `input`, which makes the fake editor re-render and drop the caret. */
function openMenu(text: string, caret = text.length, saved = items): void {
  type(text, caret, saved);
  input.addEventListener(
    'input',
    () => document.getSelection()!.collapse(input.querySelector('span')!.firstChild, caret),
    { once: true },
  );
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

beforeEach(() => vi.restoreAllMocks());
afterEach(() => {
  controller?.destroy();
  controller = null;
  editor.restore();
  document.body.replaceChildren();
});

describe('slash prompts in a Lexical composer', () => {
  it('writes the whole prompt in place of the query, keeping the text around it', async () => {
    openMenu('before /trans after', 'before /trans'.length);
    expect(menuOpen()).toBe(true);
    expect(press('Enter').defaultPrevented).toBe(true);
    await flush();
    expect(editor.text()).toBe('before Translate the following text into Chinese. after');
    expect(input.textContent).toBe(editor.text());
    expect(menuOpen()).toBe(false);
    // Nothing is left to expand, so the send goes to the page untouched.
    expect(press('Enter').defaultPrevented).toBe(false);
  });

  it('keeps the line breaks of a longer prompt', async () => {
    openMenu('/lin');
    press('Enter');
    await flush();
    expect(editor.text()).toBe('one\n\ntwo');
  });

  it('completes the name with Tab', async () => {
    openMenu('/trans');
    press('Tab');
    await flush();
    expect(editor.text()).toBe('/Translator');
    expect(menuOpen()).toBe(true);
    press('Enter');
    await flush();
    expect(editor.text()).toBe('Translate the following text into Chinese.');
  });

  it('keeps the text around a completion the reader undid', async () => {
    openMenu('before /trans after', 'before /trans'.length);
    press('Tab');
    await flush();
    // Undo puts the shorter query back without an `input` event.
    const words = input.querySelector('span')!.firstChild!;
    const selection = document.getSelection()!;
    selection.setBaseAndExtent(words, 'before '.length, words, 'before /Translator'.length);
    insertLexicalText(input, '/trans');
    await flush();
    press('Enter');
    await flush();
    expect(editor.text()).toBe('before Translate the following text into Chinese. after');
  });

  it('takes a query that grew without an input event whole', async () => {
    openMenu('/tr');
    insertLexicalText(input, 'ans');
    await flush();
    press('Enter');
    await flush();
    expect(editor.text()).toBe('Translate the following text into Chinese.');
  });

  it('replaces only up to the caret when the text after it completes the name', async () => {
    openMenu('/Code Review after', '/Code Review'.length);
    document.getSelection()!.collapse(input.querySelector('span')!.firstChild, '/Code'.length);
    document.dispatchEvent(new Event('selectionchange'));
    press('Enter');
    await flush();
    expect(editor.text()).toBe('Review this code and report correctness issues. Review after');
  });

  /** Replaces the text between two offsets of the first line, as a paste over a selection would. */
  async function paste(start: number, end: number, text: string): Promise<void> {
    const words = input.querySelector('span')!.firstChild!;
    document.getSelection()!.setBaseAndExtent(words, start, words, end);
    insertLexicalText(input, text);
    await flush();
  }

  it.each([
    ['another paragraph', 3, 3, 'ans\nnotes'],
    ['a text that is no query', 0, 3, 'draft for review'],
  ])('closes when a paste leaves %s at the caret', async (_case, start, end, text) => {
    openMenu('/tr');
    await paste(start, end, text);
    expect(menuOpen()).toBe(false);
    expect(press('Enter').defaultPrevented).toBe(false);
  });

  it('lists what a paste of the same length asks for', async () => {
    openMenu('/tr');
    await paste(1, 3, 'co');
    press('Tab');
    await flush();
    expect(editor.text()).toBe('/Code Review');
  });

  it('reads the query on its own line only', async () => {
    type('/co\nde', 0);
    document.getSelection()!.collapse(input.querySelectorAll('span')[1].firstChild, 2);
    expect(readPromptQuery(input)).toBeNull();
    // A line that starts with the slash needs no space before it.
    controller!.destroy();
    type('hello\n/tr', 0);
    document.getSelection()!.collapse(input.querySelectorAll('span')[1].firstChild, 3);
    expect(readPromptQuery(input)).toMatchObject({ query: 'tr', start: 5, end: 8 });
  });

  const chosen = () => {
    expect(menuOpen()).toBe(true);
    return document.querySelector('.gv-pm-slash-option[aria-selected="true"]')!.textContent;
  };

  it('keeps the highlighted prompt after an undo, whatever row the pointer rests on', async () => {
    openMenu('/co', 3, [
      { id: 'a', name: 'Code Review', text: 'review', tags: [], createdAt: 1 },
      { id: 'b', name: 'Coder', text: 'coder', tags: [], createdAt: 2 },
    ]);
    press('ArrowDown');
    const name = chosen()!;
    press('Tab');
    await flush();
    expect(editor.text()).toBe(`/${name}`);
    await paste(1, name.length + 1, 'co');
    document
      .querySelector('.gv-pm-slash-option')!
      .dispatchEvent(new MouseEvent('mouseenter', { clientX: 5, clientY: 5 }));
    expect(chosen()).toBe(name);
    // Moving onto another row still selects it.
    const row = document.querySelector('.gv-pm-slash-option')!;
    row.dispatchEvent(new MouseEvent('mouseover', { clientX: 9, clientY: 9, bubbles: true }));
    row.dispatchEvent(new MouseEvent('mouseenter', { clientX: 9, clientY: 9 }));
    expect(chosen()).not.toBe(name);
  });

  it('keeps a highlighted menu entry when the query changes', async () => {
    vi.spyOn(voyagerPanelOpener, 'available').mockReturnValue(true);
    openMenu('/');
    press('ArrowUp');
    const entry = chosen();
    expect(items.map((item) => item.name)).not.toContain(entry);
    await paste(0, 1, ' /');
    expect(chosen()).toBe(entry);
  });

  it('announces its edit, for draft saving, without opening the menu again', async () => {
    openMenu('/pat', 4, [{ id: 'p', name: 'Path', text: 'open /pat', tags: [], createdAt: 1 }]);
    const seen: string[] = [];
    document.body.addEventListener('input', () => seen.push(input.textContent!));
    press('Enter');
    await flush();
    expect(seen).toEqual(['open /pat']);
    expect(menuOpen()).toBe(false);
  });

  it('stops following the composer once it is torn down', async () => {
    withQueryRect(() => openMenu('/tr'));
    controller!.destroy();
    controller = null;
    await paste(3, 3, 'a');
    withQueryRect(() => document.dispatchEvent(new Event('selectionchange')));
    expect(document.getElementById('gv-pm-slash-ghost')).toBeNull();
  });

  it('takes a clicked row at the query the composer holds now', async () => {
    openMenu('/trans');
    press('Tab');
    await flush();
    document.getSelection()!.selectAllChildren(input);
    insertLexicalText(input, '/tr');
    await flush();
    document
      .querySelector('.gv-pm-slash-option')!
      .dispatchEvent(new MouseEvent('mousedown', { button: 0, bubbles: true, cancelable: true }));
    await flush();
    expect(editor.text()).toBe('Translate the following text into Chinese.');
  });

  it('places a clicked prompt when Firefox cancels beforeinput before Lexical commits', async () => {
    openMenu('/trans');
    // Firefox Gemini: the synthetic beforeinput is canceled, and no text lands.
    const blocker = (event: Event) => {
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    input.addEventListener('beforeinput', blocker, true);
    input.addEventListener('paste', (event) => {
      event.preventDefault();
      const text = (event as ClipboardEvent).clipboardData?.getData('text/plain') ?? '';
      input.removeEventListener('beforeinput', blocker, true);
      insertLexicalText(input, text);
    });
    document
      .querySelector('.gv-pm-slash-option')!
      .dispatchEvent(new MouseEvent('mousedown', { button: 0, bubbles: true, cancelable: true }));
    await flush();
    expect(editor.text()).toContain('Translate the following text into Chinese.');
    expect(input.textContent).toContain('Translate the following text into Chinese.');
  });

  it('opens no template for an account that changed meanwhile', async () => {
    openMenu('/fill');
    press('Enter');
    document.body.insertAdjacentHTML(
      'beforeend',
      '<a aria-label="Google Account: Other (other@example.com)" href="https://accounts.google.com/SignOutOptions"></a>',
    );
    await flush();
    expect(document.querySelector('.gv-pm-slot')).toBeNull();
  });

  it('keeps the line break before the query', async () => {
    type('hello \n/trans', 0);
    const line = input.querySelectorAll('span')[1].firstChild!;
    document.getSelection()!.collapse(line, '/trans'.length);
    expect(completeQuery(getPromptQuery(input)!, 'Translator')).toBe(true);
    await flush();
    expect(editor.text()).toBe('hello \n/Translator');
  });

  it('opens on a lone slash, which fires no input event', async () => {
    type(' ');
    input.addEventListener('beforeinput', (event) => event.preventDefault(), { once: true });
    input.dispatchEvent(
      new InputEvent('beforeinput', {
        inputType: 'insertText',
        data: '/',
        bubbles: true,
        cancelable: true,
      }),
    );
    input.querySelector('span')!.textContent = '/';
    document.getSelection()!.collapse(input.querySelector('span')!.firstChild, 1);
    await vi.waitFor(() => expect(menuOpen()).toBe(true));
  });

  it('opens a template on its completed name, without reopening the list', async () => {
    openMenu('/fill');
    press('Enter');
    await flush();
    expect(editor.text()).toBe('/Filled');
    expect(menuOpen()).toBe(false);
    expect(document.querySelector('.gv-pm-slot')).not.toBeNull();
  });

  it('opens no template once the menu is torn down', async () => {
    openMenu('/fill');
    press('Enter');
    controller!.destroy();
    controller = null;
    await flush();
    expect(document.querySelector('.gv-pm-slot')).toBeNull();
  });

  it('takes the query out before running a menu entry', async () => {
    type('hi /');
    // What the entry finds in the composer when it runs.
    const run = vi.fn(() => input.textContent);
    runSlashAction({ label: 'Panel', run }, getPromptQuery(input)!);
    await flush();
    expect(editor.text()).toBe('hi ');
    expect(run).toHaveReturnedWith('hi ');
  });
});
