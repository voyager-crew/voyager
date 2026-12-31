import './__tests__/handoffPage';
import { describe, expect, it, vi } from 'vitest';
import browser from 'webextension-polyfill';

import { applyNativeEditingCommand } from '@/tests/nativeEditing';

import {
  currentPendingStorageKey,
  storedPending,
  pendingEntryCount,
  seedPending,
  createScope,
  addComposer,
  addTemporaryExit,
  storageState,
} from './__tests__/handoffPage';
import {
  hasCurrentComposerAttachments,
  isCurrentComposerAttachmentRemovalControl,
} from './composerDelivery';
import {
  cancelPendingHandoffRecovery,
  getChatGptNewChatPath,
  handoffTemporaryChat,
  isTemporaryChat,
  resumePendingHandoff,
} from './handoff';
import { discardPendingHandoff } from './pendingHandoff';
import {
  CHATGPT_HANDOFF_CANCEL_EXPIRY_MESSAGE,
  CHATGPT_HANDOFF_SCHEDULE_EXPIRY_MESSAGE,
  PENDING_HANDOFF_TAB_KEY,
} from './storage';

describe('temporary chat handoff', () => {
  it('detects temporary mode from the route or native toggle state', () => {
    history.replaceState({}, '', '/?temporary-chat=true');
    expect(isTemporaryChat()).toBe(true);
    history.replaceState({}, '', '/');
    const toggle = document.createElement('button');
    toggle.dataset.testid = 'temporary-chat-toggle';
    toggle.setAttribute('aria-label', 'Close temporary chat');
    document.body.appendChild(toggle);
    expect(isTemporaryChat()).toBe(true);
  });

  it('keeps the active account prefix in fallback new-chat navigation', () => {
    history.replaceState({}, '', '/u/12/c/example');
    expect(getChatGptNewChatPath()).toBe('/u/12/');
    history.replaceState({}, '', '/g/g-example/c/example');
    expect(getChatGptNewChatPath()).toBe('/g/g-example/');
    history.replaceState({}, '', '/u/12/g/g-example/c/example');
    expect(getChatGptNewChatPath()).toBe('/u/12/g/g-example/');
    history.replaceState({}, '', '/c/example');
    expect(getChatGptNewChatPath()).toBe('/');
  });

  it('detects a native attachment preview in the live composer draft', () => {
    const form = document.createElement('form');
    const composer = document.createElement('div');
    composer.id = 'prompt-textarea';
    composer.contentEditable = 'true';
    composer.setAttribute('role', 'textbox');
    form.appendChild(composer);
    document.body.appendChild(form);

    expect(hasCurrentComposerAttachments()).toBe(false);
    const preview = document.createElement('div');
    preview.dataset.testid = 'attachment-preview';
    form.appendChild(preview);
    expect(hasCurrentComposerAttachments()).toBe(true);

    preview.dataset.testid = 'file-upload-preview';
    expect(hasCurrentComposerAttachments()).toBe(true);

    preview.dataset.testid = 'upload-file-picker';
    expect(hasCurrentComposerAttachments()).toBe(false);
  });

  it('detects a file attached through the composer when its card carries no test id', () => {
    const form = document.createElement('form');
    const composer = document.createElement('div');
    composer.id = 'prompt-textarea';
    composer.contentEditable = 'true';
    composer.setAttribute('role', 'textbox');
    // As captured on 2026-10-18: the file input is empty once the card shows.
    form.innerHTML = '<div data-composer-attachments=""></div><input type="file" multiple />';
    form.appendChild(composer);
    document.body.appendChild(form);
    expect(hasCurrentComposerAttachments()).toBe(false);

    form.querySelector('[data-composer-attachments]')!.innerHTML =
      '<div><span><span>report.txt</span><button type="button" aria-label="移除 report.txt"></button></span></div>';
    expect(hasCurrentComposerAttachments()).toBe(true);
  });

  it('recognizes only attachment removal controls in the active composer', () => {
    const form = document.createElement('form');
    const composer = document.createElement('div');
    composer.id = 'prompt-textarea';
    composer.contentEditable = 'true';
    composer.setAttribute('role', 'textbox');
    const preview = document.createElement('div');
    preview.dataset.testid = 'file-upload-preview';
    const remove = document.createElement('button');
    remove.setAttribute('aria-label', 'Remove file');
    preview.appendChild(remove);
    const add = document.createElement('button');
    add.dataset.testid = 'add-files-button';
    form.append(composer, preview, add);
    document.body.appendChild(form);

    expect(isCurrentComposerAttachmentRemovalControl(remove)).toBe(true);
    expect(isCurrentComposerAttachmentRemovalControl(add)).toBe(false);
  });

  it('hands an inline transcript to the normal-chat composer and keeps bounded recovery state', async () => {
    const scope = createScope();
    addComposer();
    const getComposer = addTemporaryExit();

    await expect(
      handoffTemporaryChat(scope, { mode: 'inline', text: 'Continue this transcript' }),
    ).resolves.toBe('ready');

    expect(getComposer()?.textContent).toContain('Continue this transcript');
    expect(pendingEntryCount()).toBe(1);
    expect(sessionStorage.getItem(PENDING_HANDOFF_TAB_KEY)).not.toBeNull();
    expect(storedPending()).toMatchObject({ deliveredRoute: '/' });
    expect(browser.runtime.sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({ type: CHATGPT_HANDOFF_SCHEDULE_EXPIRY_MESSAGE }),
    );
    expect(browser.runtime.sendMessage).not.toHaveBeenCalledWith(
      expect.objectContaining({ type: CHATGPT_HANDOFF_CANCEL_EXPIRY_MESSAGE }),
    );
  });

  it('does not cancel recovery for synchronous beforeinput from its own composer write', async () => {
    const scope = createScope();
    addComposer();
    addTemporaryExit();
    scope.on(document, 'beforeinput', cancelPendingHandoffRecovery, { capture: true });
    Object.defineProperty(document, 'execCommand', {
      configurable: true,
      value: vi.fn((command: string, showUI?: boolean, text?: string) => {
        document
          .querySelector<HTMLElement>('#prompt-textarea')
          ?.dispatchEvent(
            new InputEvent('beforeinput', { bubbles: true, inputType: 'insertText' }),
          );
        return applyNativeEditingCommand(command, showUI, text);
      }),
    });

    await expect(
      handoffTemporaryChat(scope, { mode: 'inline', text: 'Keep this handoff' }),
    ).resolves.toBe('ready');

    expect(document.querySelector('#prompt-textarea')?.textContent).toContain('Keep this handoff');
    expect(pendingEntryCount()).toBe(1);
  });

  it('accepts a reused composer node and verifies multiline content by rendered text', async () => {
    const scope = createScope();
    history.replaceState({}, '', '/?temporary-chat=true');
    const composer = addComposer('Unsent follow-up');
    const toggle = document.createElement('button');
    toggle.dataset.testid = 'temporary-chat-toggle';
    toggle.setAttribute('aria-label', 'Close temporary chat');
    toggle.addEventListener('click', () => {
      history.replaceState({}, '', '/');
      toggle.remove();
    });
    document.body.appendChild(toggle);

    await expect(
      handoffTemporaryChat(scope, { mode: 'inline', text: 'First line\n\nThird line' }),
    ).resolves.toBe('ready');

    expect(composer.textContent).toContain('First line');
    expect(composer.textContent).toContain('Third line');
    expect(composer.textContent.indexOf('First line')).toBeLessThan(
      composer.textContent.indexOf('Unsent follow-up'),
    );
    expect(pendingEntryCount()).toBe(1);
  });

  it('ignores another page editor before the real ChatGPT composer', async () => {
    const scope = createScope();
    const canvas = document.createElement('div');
    canvas.contentEditable = 'true';
    canvas.setAttribute('role', 'textbox');
    canvas.textContent = 'Canvas draft';
    document.body.appendChild(canvas);
    addComposer();
    const getComposer = addTemporaryExit();

    await expect(
      handoffTemporaryChat(scope, { mode: 'inline', text: 'Private handoff' }),
    ).resolves.toBe('ready');

    expect(canvas.textContent).toBe('Canvas draft');
    expect(getComposer()?.textContent).toContain('Private handoff');
  });

  it('does not leave temporary mode when extension storage rejects the pending payload', async () => {
    const scope = createScope();
    history.replaceState({}, '', '/?temporary-chat=true');
    addComposer();
    const toggle = document.createElement('button');
    toggle.dataset.testid = 'temporary-chat-toggle';
    toggle.setAttribute('aria-label', 'Close temporary chat');
    const click = vi.spyOn(toggle, 'click');
    document.body.appendChild(toggle);
    vi.mocked(browser.storage.local.set).mockRejectedValueOnce(new Error('quota exceeded'));

    await expect(
      handoffTemporaryChat(scope, { mode: 'inline', text: 'Keep this private' }),
    ).resolves.toBe('storage-failed');

    expect(click).not.toHaveBeenCalled();
    expect(isTemporaryChat()).toBe(true);
    expect(pendingEntryCount()).toBe(0);
    expect(sessionStorage.getItem(PENDING_HANDOFF_TAB_KEY)).toBeNull();
  });

  it('keeps the expiry alarm when pending storage deletion fails', async () => {
    seedPending({ mode: 'inline', text: 'Delete me later' });
    const storageKey = currentPendingStorageKey()!;
    vi.mocked(browser.storage.local.remove).mockRejectedValueOnce(new Error('storage busy'));

    await discardPendingHandoff();

    expect(browser.runtime.sendMessage).not.toHaveBeenCalledWith(
      expect.objectContaining({ type: CHATGPT_HANDOFF_CANCEL_EXPIRY_MESSAGE }),
    );
    expect(storageState.has(storageKey)).toBe(true);
  });

  it('does not leave temporary mode when durable expiry scheduling fails', async () => {
    const scope = createScope();
    history.replaceState({}, '', '/?temporary-chat=true');
    addComposer();
    const toggle = document.createElement('button');
    toggle.dataset.testid = 'temporary-chat-toggle';
    toggle.setAttribute('aria-label', 'Close temporary chat');
    const click = vi.spyOn(toggle, 'click');
    document.body.appendChild(toggle);
    vi.mocked(browser.runtime.sendMessage).mockImplementation(async (message: unknown) =>
      (message as { type?: string }).type === CHATGPT_HANDOFF_SCHEDULE_EXPIRY_MESSAGE
        ? { ok: false }
        : { ok: true, tabId: 42 },
    );

    await expect(
      handoffTemporaryChat(scope, { mode: 'inline', text: 'Keep this private' }),
    ).resolves.toBe('storage-failed');

    expect(click).not.toHaveBeenCalled();
    expect(pendingEntryCount()).toBe(0);
    expect(sessionStorage.getItem(PENDING_HANDOFF_TAB_KEY)).toBeNull();
  });

  it('preserves pending delivery when the normal composer mounts after the wait budget', async () => {
    vi.useFakeTimers();
    const scope = createScope();
    history.replaceState({}, '', '/?temporary-chat=true');
    const staleComposer = addComposer('Temporary draft');
    const toggle = document.createElement('button');
    toggle.dataset.testid = 'temporary-chat-toggle';
    toggle.setAttribute('aria-label', 'Close temporary chat');
    toggle.addEventListener('click', () => {
      history.replaceState({}, '', '/');
      toggle.remove();
      staleComposer.remove();
    });
    const newChat = document.createElement('a');
    newChat.dataset.testid = 'create-new-chat-button';
    newChat.href = '/';
    newChat.addEventListener('click', (event) => event.preventDefault());
    document.body.append(toggle, newChat);

    const handoff = handoffTemporaryChat(scope, {
      mode: 'inline',
      text: 'Deliver after a slow mount',
    });
    await vi.advanceTimersByTimeAsync(4_700);

    await expect(handoff).resolves.toBe('composer-missing');
    expect(storedPending()).toBeDefined();

    const normalComposer = addComposer();
    const resume = resumePendingHandoff(scope);
    await vi.advanceTimersByTimeAsync(800);
    await expect(resume).resolves.toBe('ready');
    expect(normalComposer.textContent).toContain('Deliver after a slow mount');
    expect(pendingEntryCount()).toBe(1);
  });

  it('restores an unsent temporary-chat draft after the new-chat fallback replaces the composer', async () => {
    vi.useFakeTimers();
    const scope = createScope();
    history.replaceState({}, '', '/?temporary-chat=true');
    const temporaryComposer = addComposer('Unsent follow-up');
    let normalComposer: HTMLElement | null = null;
    // Live ChatGPT, December 2026: a button, with a second copy in the hidden rail.
    const sidebar = document.createElement('nav');
    sidebar.innerHTML = `<div inert><button data-initial-home-action="new-chat"></button></div>
      <button data-initial-home-action="new-chat"></button>`;
    sidebar.lastElementChild!.addEventListener('click', () => {
      history.replaceState({}, '', '/');
      temporaryComposer.remove();
      normalComposer = addComposer();
    });
    document.body.appendChild(sidebar);

    const handoff = handoffTemporaryChat(scope, {
      mode: 'inline',
      text: 'Continue the saved transcript',
    });
    await vi.advanceTimersByTimeAsync(900);

    await expect(handoff).resolves.toBe('ready');
    const mountedComposer = document.querySelector<HTMLElement>('#prompt-textarea');
    expect(mountedComposer).toBe(normalComposer);
    expect(mountedComposer?.textContent).toContain('Continue the saved transcript');
    expect(mountedComposer?.textContent).toContain('Unsent follow-up');
    expect(mountedComposer!.textContent.indexOf('Continue the saved transcript')).toBeLessThan(
      mountedComposer!.textContent.indexOf('Unsent follow-up'),
    );
    expect(pendingEntryCount()).toBe(1);
  });

  it('honors user cancellation while the active handoff is still writing pending state', async () => {
    const scope = createScope();
    history.replaceState({}, '', '/?temporary-chat=true');
    const composer = addComposer('Draft edited by the user');
    const toggle = document.createElement('button');
    toggle.dataset.testid = 'temporary-chat-toggle';
    toggle.setAttribute('aria-label', 'Close temporary chat');
    document.body.appendChild(toggle);
    let finishWrite!: () => void;
    vi.mocked(browser.storage.local.set).mockImplementationOnce(
      (items) =>
        new Promise<void>((resolve) => {
          finishWrite = () => {
            for (const [key, value] of Object.entries(items)) storageState.set(key, value);
            resolve();
          };
        }),
    );

    const handoff = handoffTemporaryChat(scope, {
      mode: 'inline',
      text: 'Do not deliver after cancellation',
    });
    await vi.waitFor(() => expect(finishWrite).toBeTypeOf('function'));
    cancelPendingHandoffRecovery();
    finishWrite();

    await expect(handoff).rejects.toMatchObject({ name: 'AbortError' });
    expect(composer.textContent).toBe('Draft edited by the user');
    expect(isTemporaryChat()).toBe(true);
    expect(pendingEntryCount()).toBe(0);
  });

  it('redelivers when ChatGPT replaces the accepted composer after the old wait budget', async () => {
    vi.useFakeTimers();
    const scope = createScope();
    history.replaceState({}, '', '/?temporary-chat=true');
    const staleComposer = addComposer('Unsent follow-up');
    let replacement: HTMLElement | null = null;
    const toggle = document.createElement('button');
    toggle.dataset.testid = 'temporary-chat-toggle';
    toggle.setAttribute('aria-label', 'Close temporary chat');
    toggle.addEventListener('click', () => {
      history.replaceState({}, '', '/');
      toggle.remove();
      window.setTimeout(() => {
        staleComposer.remove();
        replacement = addComposer();
      }, 800);
    });
    document.body.appendChild(toggle);

    const handoff = handoffTemporaryChat(scope, {
      mode: 'inline',
      text: 'Continue the stable transcript',
    });
    await vi.advanceTimersByTimeAsync(600);

    await expect(handoff).resolves.toBe('ready');
    expect(pendingEntryCount()).toBe(1);

    await vi.advanceTimersByTimeAsync(300);
    await expect(resumePendingHandoff(scope)).resolves.toBeNull();
    const settledComposer = document.querySelector<HTMLElement>('#prompt-textarea');
    expect(settledComposer).toBe(replacement);
    expect(settledComposer?.textContent).toContain('Continue the stable transcript');
    expect(settledComposer?.textContent).toContain('Unsent follow-up');
    expect(pendingEntryCount()).toBe(1);
  });
});
