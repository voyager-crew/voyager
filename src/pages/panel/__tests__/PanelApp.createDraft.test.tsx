// @vitest-environment jsdom
import { act } from 'react';

import { describe, expect, it, vi } from 'vitest';

import { PANEL_MESSAGE } from '@/features/panel/protocol';

import { CREATE_REQUEST_ID } from '../create/CreateView';
import { CREATE_DRAFT_SAVE_DELAY_MS, createDraftKey } from '../create/useCreateDraft';
import {
  CLAUDE,
  GEMINI,
  byId,
  click,
  close,
  en,
  extensionApi,
  flush,
  local,
  mount,
  tab,
} from './panelHarness';

vi.mock('webextension-polyfill', async () => ({
  default: (await import('./panelBrowserApi')).extensionApi,
}));

const GEMINI_KEY = createDraftKey(GEMINI);
const field = () => byId(CREATE_REQUEST_ID) as HTMLTextAreaElement;
const createButton = () =>
  Array.from(document.querySelectorAll('button')).find(
    (candidate) => candidate.textContent === en.panelCreateOnPage,
  ) ?? null;
const stored = (key = GEMINI_KEY) => (local[key] as { text?: string } | undefined)?.text;

async function write(text: string): Promise<void> {
  const setValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
  await act(async () => {
    setValue.call(field(), text);
    field().dispatchEvent(new Event('input', { bubbles: true }));
    await flush();
  });
}

async function openCreate(context = GEMINI): Promise<void> {
  await mount(context);
  await click(tab('create'));
}

function pageAnswers(response: unknown): void {
  extensionApi.runtime.sendMessage.mockImplementation(
    async (message: { type?: string; payload?: { request?: { type?: string } } }) => {
      if (message?.type !== PANEL_MESSAGE.tabRequest) return undefined;
      if (message.payload?.request?.type !== 'gv.create.start') {
        return { ok: true, response: undefined };
      }
      return { ok: true, response };
    },
  );
}

describe('the Create tab draft', () => {
  it('saves while typing and gives the text back when the panel opens again', async () => {
    await openCreate();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await write('Round my messages');
    expect(stored()).toBeUndefined();
    act(() => vi.advanceTimersByTime(CREATE_DRAFT_SAVE_DELAY_MS));
    vi.useRealTimers();
    expect(stored()).toBe('Round my messages');

    await close();
    await openCreate();
    expect(field().value).toBe('Round my messages');
    expect(field().selectionStart).toBe('Round my messages'.length);
  });

  it('writes the unsaved tail when the panel frame goes away before the delay', async () => {
    await openCreate();
    await write('Round my');
    await act(async () => {
      window.dispatchEvent(new Event('pagehide'));
      await flush();
    });
    expect(stored()).toBe('Round my');
  });

  it('restores a draft saved before the page reloaded', async () => {
    local[GEMINI_KEY] = { text: 'Hide the sidebar', savedAt: 1 };
    await openCreate();
    expect(field().value).toBe('Hide the sidebar');
  });

  it('is cleared by a successful send and kept when the page refuses it', async () => {
    pageAnswers({ ok: false, reason: 'busy' });
    await openCreate();
    await write('Round my messages');
    await click(createButton());
    await close();
    expect(stored()).toBe('Round my messages');

    pageAnswers({ ok: true });
    await openCreate();
    await click(createButton());
    expect(stored()).toBeUndefined();
    await close();
    await openCreate();
    expect(field().value).toBe('');
  });

  it('is removed at once when the user empties the field', async () => {
    local[GEMINI_KEY] = { text: 'Hide the sidebar', savedAt: 1 };
    await openCreate();
    await write('');
    expect(Object.hasOwn(local, GEMINI_KEY)).toBe(false);
  });

  it('belongs to one site and one account', async () => {
    local[GEMINI_KEY] = { text: 'Gemini idea', savedAt: 1 };
    await openCreate(CLAUDE);
    expect(field().value).toBe('');
    await write('Claude idea');
    await close();
    expect(stored(createDraftKey(CLAUDE))).toBe('Claude idea');

    await openCreate({ ...GEMINI, pageUrl: 'https://gemini.google.com/u/1/app', accountSlot: '1' });
    expect(field().value).toBe('');
    await close();
    await openCreate(GEMINI);
    expect(field().value).toBe('Gemini idea');
  });
});
