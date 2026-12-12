import './__tests__/handoffPage';
import { describe, expect, it, vi } from 'vitest';
import browser from 'webextension-polyfill';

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
import { readComposerText } from './composerDelivery';
import {
  cancelPendingHandoffRecovery,
  discardDeliveredPendingHandoff,
  handoffTemporaryChat,
  resumePendingHandoff,
} from './handoff';
import { readAccountScope } from './pendingHandoff';
import {
  CHATGPT_HANDOFF_CANCEL_EXPIRY_MESSAGE,
  CHATGPT_HANDOFF_GET_TAB_ID_MESSAGE,
  PENDING_HANDOFF_KEY,
  PENDING_HANDOFF_TAB_KEY,
} from './storage';

describe('pending handoff ownership and recovery', () => {
  it('rejects a handoff when leaving temporary mode switches accounts', async () => {
    const scope = createScope();
    history.replaceState({}, '', '/u/0/?temporary-chat=true');
    const composer = addComposer('Existing draft');
    const toggle = document.createElement('button');
    toggle.dataset.testid = 'temporary-chat-toggle';
    toggle.setAttribute('aria-label', 'Close temporary chat');
    toggle.addEventListener('click', () => {
      composer.remove();
      addComposer('Existing draft');
      history.replaceState({}, '', '/u/1/');
      toggle.remove();
    });
    document.body.appendChild(toggle);

    await expect(
      handoffTemporaryChat(scope, { mode: 'inline', text: 'Other account transcript' }),
    ).resolves.toBe('account-mismatch');
    expect(pendingEntryCount()).toBe(0);
  });

  it.each(['switch workspace', 'lose account evidence'])(
    'rejects a pending transcript after %s in the same route slot',
    async (change) => {
      history.replaceState({}, '', '/u/0/');
      document.documentElement.setAttribute('data-theme-user-id', 'private-user');
      document.documentElement.setAttribute('data-theme-account-id', 'private-workspace');
      const owner = readAccountScope();
      expect(owner).not.toContain('private-');
      seedPending({ mode: 'inline', text: 'Original transcript' }, Date.now(), owner);
      if (change === 'switch workspace')
        document.documentElement.setAttribute('data-theme-account-id', 'another');
      else document.documentElement.removeAttribute('data-theme-user-id');
      const composer = addComposer('Different draft');
      await expect(resumePendingHandoff(createScope())).resolves.toBe('account-mismatch');
      expect(composer.textContent).toBe('Different draft');
      expect(pendingEntryCount()).toBe(0);
    },
  );

  it('keeps legacy route-only recovery scoped to its slot when account evidence is absent', async () => {
    history.replaceState({}, '', '/u/3/');
    seedPending({ mode: 'inline', text: 'Legacy draft' }, Date.now(), 'route:3');
    const composer = addComposer();
    await expect(resumePendingHandoff(createScope())).resolves.toBe('ready');
    expect(composer.textContent).toBe('Legacy draft');
  });

  it('rechecks the pending owner after waiting for a composer to mount', async () => {
    vi.useFakeTimers();
    document.documentElement.setAttribute('data-theme-user-id', 'u');
    document.documentElement.setAttribute('data-theme-account-id', 'a');
    seedPending({ mode: 'inline', text: 'Original transcript' }, Date.now(), readAccountScope());
    const operation = resumePendingHandoff(createScope());
    await vi.advanceTimersByTimeAsync(100);
    document.documentElement.setAttribute('data-theme-user-id', 'different-user');
    const composer = addComposer('Unrelated');
    await vi.advanceTimersByTimeAsync(150);
    await expect(operation).resolves.toBe('account-mismatch');
    expect(composer.textContent).toBe('Unrelated');
  });

  it('keeps a pending attachment when ChatGPT rejects delivery without changing the draft', async () => {
    vi.stubGlobal('DataTransfer', undefined);
    vi.stubGlobal('ClipboardEvent', undefined);
    const scope = createScope();
    addComposer('Existing draft');
    const getComposer = addTemporaryExit();

    await expect(
      handoffTemporaryChat(scope, {
        mode: 'attachment',
        directive: 'Read the attachment',
        attachment: '# Transcript',
        filename: 'unique-transcript.md',
      }),
    ).resolves.toBe('delivery-failed');

    expect(getComposer()?.textContent).toBe('Existing draft');
    expect(storedPending()).toBeDefined();
    expect(browser.storage.local.set).toHaveBeenCalledOnce();
    expect(sessionStorage.getItem(PENDING_HANDOFF_KEY)).toBeNull();
    expect(sessionStorage.getItem(PENDING_HANDOFF_TAB_KEY)).not.toContain('# Transcript');
  });

  it('preserves formatted composer DOM when resuming a pending inline handoff', async () => {
    const scope = createScope();
    const composer = addComposer();
    composer.innerHTML = '<p><strong>First paragraph</strong></p><p>Second paragraph</p>';
    const originalDraft = composer.innerHTML;
    seedPending({ mode: 'inline', text: 'Recovered handoff' });

    await expect(resumePendingHandoff(scope)).resolves.toBe('ready');
    expect(composer.innerHTML.startsWith(originalDraft)).toBe(true);
    expect(composer.querySelector('strong')?.textContent).toBe('First paragraph');
    expect(composer.querySelectorAll('p')).toHaveLength(2);
    expect(composer.textContent).toContain('Recovered handoff');
  });

  it('detaches a copied tab without deleting the original tab pending handoff', async () => {
    const composer = addComposer('Duplicate tab draft');
    seedPending({ mode: 'inline', text: 'Original tab handoff' });
    const originalToken = sessionStorage.getItem(PENDING_HANDOFF_TAB_KEY)!;
    vi.mocked(browser.runtime.sendMessage).mockImplementation(async (message: unknown) =>
      (message as { type?: string }).type === CHATGPT_HANDOFF_GET_TAB_ID_MESSAGE
        ? { ok: true, tabId: 43 }
        : { ok: true },
    );

    await expect(resumePendingHandoff(createScope())).resolves.toBeNull();

    expect(composer.textContent).toBe('Duplicate tab draft');
    expect(sessionStorage.getItem(PENDING_HANDOFF_TAB_KEY)).toBeNull();
    expect(pendingEntryCount()).toBe(1);

    sessionStorage.setItem(PENDING_HANDOFF_TAB_KEY, originalToken);
    vi.mocked(browser.runtime.sendMessage).mockImplementation(async (message: unknown) =>
      (message as { type?: string }).type === CHATGPT_HANDOFF_GET_TAB_ID_MESSAGE
        ? { ok: true, tabId: 42 }
        : { ok: true },
    );
    composer.textContent = '';
    await expect(resumePendingHandoff(createScope())).resolves.toBe('ready');
    expect(composer.textContent).toContain('Original tab handoff');
  });

  it('does not let cancellation in a copied tab delete the original tab pending handoff', async () => {
    seedPending({ mode: 'inline', text: 'Original tab handoff' });
    vi.mocked(browser.runtime.sendMessage).mockImplementation(async (message: unknown) =>
      (message as { type?: string }).type === CHATGPT_HANDOFF_GET_TAB_ID_MESSAGE
        ? { ok: true, tabId: 43 }
        : { ok: true },
    );

    cancelPendingHandoffRecovery();
    await vi.waitFor(() => expect(sessionStorage.getItem(PENDING_HANDOFF_TAB_KEY)).toBeNull());

    expect(pendingEntryCount()).toBe(1);
    expect(browser.runtime.sendMessage).not.toHaveBeenCalledWith(
      expect.objectContaining({ type: CHATGPT_HANDOFF_CANCEL_EXPIRY_MESSAGE }),
    );
  });

  it('blocks a new resume synchronously while cancellation cleanup is still pending', async () => {
    const composer = addComposer('User replacement');
    seedPending({ mode: 'inline', text: 'Do not restore after cancellation' });
    let resolveTabId!: (value: { ok: true; tabId: number }) => void;
    vi.mocked(browser.runtime.sendMessage).mockImplementation((message: unknown) =>
      (message as { type?: string }).type === CHATGPT_HANDOFF_GET_TAB_ID_MESSAGE
        ? new Promise((resolve) => {
            resolveTabId = resolve;
          })
        : Promise.resolve({ ok: true }),
    );

    cancelPendingHandoffRecovery();
    expect(sessionStorage.getItem(PENDING_HANDOFF_TAB_KEY)).toBeNull();
    await expect(resumePendingHandoff(createScope())).resolves.toBeNull();
    expect(composer.textContent).toBe('User replacement');
    expect(pendingEntryCount()).toBe(1);

    resolveTabId({ ok: true, tabId: 42 });
    await vi.waitFor(() => expect(pendingEntryCount()).toBe(0));
  });

  it('restores a short draft as its own segment instead of matching an unrelated substring', async () => {
    const composer = addComposer('data');
    seedPending({ mode: 'inline', text: 'Recovered handoff' }, Date.now(), 'route:default', 'a');

    await expect(resumePendingHandoff(createScope())).resolves.toBe('ready');

    expect(composer.textContent).toContain('data');
    expect(composer.textContent).toContain('Recovered handoff');
    expect(readComposerText(composer).trimEnd().split(/\n+/).at(-1)).toBe('a');
  });

  it('restores a draft separately when the transcript already contains the exact draft line', async () => {
    const composer = addComposer();
    seedPending(
      { mode: 'inline', text: 'Recovered handoff\n\nFollow up\n\nEarlier answer' },
      Date.now(),
      'route:default',
      'Follow up',
    );

    await expect(resumePendingHandoff(createScope())).resolves.toBe('ready');

    expect(composer.textContent?.match(/Follow up/g)).toHaveLength(2);
    expect(readComposerText(composer).trimEnd().split(/\n+/).at(-1)).toBe('Follow up');
  });

  it('discards delivered recovery state instead of replaying it on another chat route', async () => {
    const composer = addComposer('Current chat draft');
    seedPending({ mode: 'inline', text: 'Old delivered handoff' });
    const storageKey = currentPendingStorageKey()!;
    storageState.set(storageKey, {
      ...(storageState.get(storageKey) as object),
      deliveredRoute: '/c/old-chat',
    });
    history.replaceState({}, '', '/c/new-chat');

    await expect(resumePendingHandoff(createScope())).resolves.toBeNull();

    expect(composer.textContent).toBe('Current chat draft');
    expect(pendingEntryCount()).toBe(0);
  });

  it('stops delivered recovery before the user edits the composer', async () => {
    const composer = addComposer();
    seedPending({ mode: 'inline', text: 'Recovered handoff' });
    await expect(resumePendingHandoff(createScope())).resolves.toBe('ready');

    discardDeliveredPendingHandoff();
    await vi.waitFor(() => expect(pendingEntryCount()).toBe(0));

    composer.textContent = 'User replacement';
    await expect(resumePendingHandoff(createScope())).resolves.toBeNull();
    expect(composer.textContent).toBe('User replacement');
  });

  it('finishes attachment delivery in the live composer when ChatGPT replaces the editor', async () => {
    class TestDataTransfer {
      private readonly transferredFiles: File[] = [];
      readonly items = {
        add: (file: File) => {
          this.transferredFiles.push(file);
        },
      };
      readonly setData = vi.fn();
      get files(): File[] {
        return this.transferredFiles;
      }
    }
    class TestClipboardEvent extends Event {
      readonly clipboardData: TestDataTransfer;
      constructor(type: string, init: EventInit & { clipboardData: TestDataTransfer }) {
        super(type, init);
        this.clipboardData = init.clipboardData;
      }
    }
    vi.stubGlobal('DataTransfer', TestDataTransfer);
    vi.stubGlobal('ClipboardEvent', TestClipboardEvent);

    const oldForm = document.createElement('form');
    const oldComposer = document.createElement('div');
    oldComposer.id = 'prompt-textarea';
    oldComposer.contentEditable = 'true';
    oldComposer.setAttribute('role', 'textbox');
    oldForm.appendChild(oldComposer);
    document.body.appendChild(oldForm);

    oldComposer.addEventListener('paste', () => {
      oldForm.remove();
      const liveForm = document.createElement('form');
      const replacement = document.createElement('div');
      replacement.id = 'prompt-textarea';
      replacement.contentEditable = 'true';
      replacement.setAttribute('role', 'textbox');
      const preview = document.createElement('div');
      preview.dataset.testid = 'attachment-preview';
      preview.textContent = 'handoff.md';
      liveForm.append(replacement, preview);
      document.body.appendChild(liveForm);
    });
    seedPending(
      {
        mode: 'attachment',
        directive: 'Read the saved handoff',
        attachment: '# Transcript',
        filename: 'handoff.md',
      },
      Date.now(),
      'route:default',
      'Unsent follow-up',
    );

    await expect(resumePendingHandoff(createScope())).resolves.toBe('ready');

    const liveComposer = document.querySelector<HTMLElement>('#prompt-textarea');
    expect(oldComposer.isConnected).toBe(false);
    expect(liveComposer?.textContent).toContain('Read the saved handoff');
    expect(readComposerText(liveComposer!).trimEnd().split(/\n+/).at(-1)).toBe('Unsent follow-up');
  });

  it('does not restore an attachment after the user cancels while its preview is mounting', async () => {
    vi.useFakeTimers();
    class TestDataTransfer {
      private readonly transferredFiles: File[] = [];
      readonly items = {
        add: (file: File) => {
          this.transferredFiles.push(file);
        },
      };
      readonly setData = vi.fn();
      get files(): File[] {
        return this.transferredFiles;
      }
    }
    class TestClipboardEvent extends Event {
      readonly clipboardData: TestDataTransfer;
      constructor(type: string, init: EventInit & { clipboardData: TestDataTransfer }) {
        super(type, init);
        this.clipboardData = init.clipboardData;
      }
    }
    vi.stubGlobal('DataTransfer', TestDataTransfer);
    vi.stubGlobal('ClipboardEvent', TestClipboardEvent);

    const form = document.createElement('form');
    const composer = document.createElement('div');
    composer.id = 'prompt-textarea';
    composer.contentEditable = 'true';
    composer.setAttribute('role', 'textbox');
    form.appendChild(composer);
    document.body.appendChild(form);
    const paste = vi.fn(() => {
      window.setTimeout(() => {
        const preview = document.createElement('div');
        preview.dataset.testid = 'attachment-preview';
        preview.textContent = 'slow-handoff.md';
        form.appendChild(preview);
      }, 300);
    });
    composer.addEventListener('paste', paste);
    seedPending({
      mode: 'attachment',
      directive: 'Do not restore this directive',
      attachment: '# Old transcript',
      filename: 'slow-handoff.md',
    });

    const resume = resumePendingHandoff(createScope());
    await vi.advanceTimersByTimeAsync(0);
    expect(paste).toHaveBeenCalledOnce();
    cancelPendingHandoffRecovery();
    await vi.advanceTimersByTimeAsync(500);

    await expect(resume).resolves.toBeNull();
    expect(composer.textContent).not.toContain('Do not restore this directive');
    expect(pendingEntryCount()).toBe(0);
  });
});
