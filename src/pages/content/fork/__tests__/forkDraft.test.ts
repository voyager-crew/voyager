import './forkPage';
import { describe, expect, it, vi } from 'vitest';
import browser from 'webextension-polyfill';

import type { ForkNode } from '@/core/types/fork';
import { confirmDriver } from '@/tests/confirmDriver';
import { toastDriver } from '@/tests/toastDriver';

import { mountFork, sendMessageMock, flushMicrotasks } from './forkPage';

describe('fork draft creation and Markdown handoff', () => {
  it.each([
    ['/u/1/app/conv-source', '/u/1/app'],
    ['/u/2/app/conv-source', '/u/2/app'],
    ['/u/12/app/conv-source', '/u/12/app'],
    ['/app/conv-source', '/app'],
  ])(
    'opens the fork draft under the matching Gemini account route for %s',
    async (currentPath, expectedPath) => {
      window.history.replaceState({}, '', currentPath);
      document.body.innerHTML = `
        <main>
          <div class="conversation-container" id="1111111111111111">
            <div class="user-query-container">
              <div class="user-query-bubble-with-background">user-1</div>
              <div class="actions">
                <div id="copy-anchor">
                  <button data-test-id="copy-button" class="action-button" aria-label="Copy prompt">
                    <mat-icon fonticon="content_copy"></mat-icon>
                  </button>
                </div>
              </div>
            </div>
            <div class="response-container">
              <div class="markdown-main-panel">assistant-1</div>
            </div>
          </div>
        </main>
      `;

      const userContainer = document.querySelector<HTMLElement>('.user-query-container');
      const responseContainer = document.querySelector<HTMLElement>('.response-container');
      if (!userContainer || !responseContainer) {
        throw new Error('test DOM setup failed');
      }

      Object.defineProperty(userContainer, 'offsetTop', { value: 0, configurable: true });
      Object.defineProperty(responseContainer, 'offsetTop', { value: 100, configurable: true });

      sendMessageMock.mockImplementation(
        (
          rawMessage: unknown,
          callback: (response: { ok: boolean; [key: string]: unknown }) => void,
        ) => {
          const message = rawMessage as { type?: string };
          if (message.type === 'gv.fork.getForConversation') {
            callback({ ok: true, nodes: [] });
            return;
          }
          callback({ ok: true });
        },
      );

      const openSpy = vi.spyOn(window, 'open').mockReturnValue({} as Window);

      mountFork();
      vi.advanceTimersByTime(1000);
      await flushMicrotasks();

      const forkButton = document.querySelector<HTMLElement>('.gv-fork-btn');
      expect(forkButton).not.toBeNull();
      forkButton?.click();

      confirmDriver.answer('Fork');
      await flushMicrotasks();

      expect(openSpy).toHaveBeenCalledWith(`${window.location.origin}${expectedPath}`, '_blank');
      openSpy.mockRestore();
    },
  );

  it('does not fork when the conversation changes while the fork confirm is open', async () => {
    window.history.replaceState({}, '', '/app/conv-source');
    document.body.innerHTML = `
      <main>
        <div class="conversation-container" id="1111111111111111">
          <div class="user-query-container">
            <div class="user-query-bubble-with-background">user-1</div>
          </div>
          <div class="response-container">
            <div class="markdown-main-panel">assistant-1</div>
          </div>
        </div>
      </main>
    `;
    const userContainer = document.querySelector<HTMLElement>('.user-query-container')!;
    const responseContainer = document.querySelector<HTMLElement>('.response-container')!;
    Object.defineProperty(userContainer, 'offsetTop', { value: 0, configurable: true });
    Object.defineProperty(responseContainer, 'offsetTop', { value: 100, configurable: true });
    sendMessageMock.mockImplementation(
      (_message: unknown, callback: (response: { ok: boolean; nodes?: [] }) => void) =>
        callback({ ok: true, nodes: [] }),
    );
    const openSpy = vi.spyOn(window, 'open').mockReturnValue({} as Window);
    mountFork();
    vi.advanceTimersByTime(1000);
    await flushMicrotasks();

    document.querySelector<HTMLElement>('.gv-fork-btn')!.click();
    // A keyboard back navigation swaps the route without a press or a scroll.
    window.history.replaceState({}, '', '/app/conv-other');
    confirmDriver.answer('Fork');
    await flushMicrotasks();

    expect(openSpy).not.toHaveBeenCalled();
    openSpy.mockRestore();
  });

  it('downloads a Markdown fork and stores a manual upload pending fork', async () => {
    window.history.replaceState({}, '', '/u/1/app/conv-source');
    document.title = 'Source / Long:Title';
    document.body.innerHTML = `
      <main>
        <div class="conversation-container" id="1111111111111111">
          <div class="user-query-container">
            <div class="user-query-bubble-with-background">user-1</div>
            <div class="actions">
              <div id="copy-anchor">
                <button data-test-id="copy-button" class="action-button" aria-label="Copy prompt">
                  <mat-icon fonticon="content_copy"></mat-icon>
                </button>
              </div>
            </div>
          </div>
          <div class="response-container">
            <div class="markdown-main-panel">assistant-1</div>
          </div>
        </div>
      </main>
    `;

    const userContainer = document.querySelector<HTMLElement>('.user-query-container');
    const responseContainer = document.querySelector<HTMLElement>('.response-container');
    if (!userContainer || !responseContainer) {
      throw new Error('test DOM setup failed');
    }

    Object.defineProperty(userContainer, 'offsetTop', { value: 0, configurable: true });
    Object.defineProperty(responseContainer, 'offsetTop', { value: 100, configurable: true });

    sendMessageMock.mockImplementation(
      (
        rawMessage: unknown,
        callback: (response: { ok: boolean; [key: string]: unknown }) => void,
      ) => {
        const message = rawMessage as { type?: string };
        if (message.type === 'gv.fork.getForConversation') {
          callback({ ok: true, nodes: [] });
          return;
        }
        callback({ ok: true });
      },
    );

    const openSpy = vi.spyOn(window, 'open').mockReturnValue({} as Window);
    const createObjectURL = vi.fn().mockReturnValue('blob:fork-md');
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', { value: createObjectURL, configurable: true });
    Object.defineProperty(URL, 'revokeObjectURL', { value: revokeObjectURL, configurable: true });
    const anchorClickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined);

    mountFork();
    vi.advanceTimersByTime(1000);
    await flushMicrotasks();

    document.querySelector<HTMLElement>('.gv-fork-btn')?.click();
    confirmDriver.answer('Download MD');
    for (let i = 0; i < 4; i++) {
      await flushMicrotasks();
    }

    const storageSet = vi.mocked(browser.storage.local.set);
    const pendingPayload = storageSet.mock.calls[0]?.[0] as
      | { gvPendingFork?: Record<string, unknown> }
      | undefined;
    const pendingFork = pendingPayload?.gvPendingFork;

    expect(openSpy).toHaveBeenCalledWith(`${window.location.origin}/u/1/app`, '_blank');
    expect(pendingFork?.mode).toBe('fileUpload');
    expect(pendingFork?.filename).toMatch(/^gemini-voyager-fork-Source - Long-Title-\d+\.md$/);
    expect(pendingFork?.markdown).toContain('You are continuing a branched conversation.');
    expect(pendingFork?.markdown).toContain('user-1');
    expect(createObjectURL).toHaveBeenCalledOnce();
    expect(anchorClickSpy).toHaveBeenCalledOnce();
    expect(document.querySelector<HTMLAnchorElement>('a[download]')?.download).toBe(
      pendingFork?.filename,
    );

    vi.advanceTimersByTime(100);
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:fork-md');

    openSpy.mockRestore();
    anchorClickSpy.mockRestore();
  });

  it('does not fork a mounted positional turn even when a legacy map may exist', async () => {
    window.history.replaceState({}, '', '/app/conv-source');
    document.body.innerHTML = `
      <main>
        <div class="user-query-container">
          <div class="user-query-bubble-with-background">mounted tail turn</div>
        </div>
        <div class="response-container">
          <div class="markdown-main-panel">assistant</div>
        </div>
      </main>
    `;

    const userContainer = document.querySelector<HTMLElement>('.user-query-container');
    const responseContainer = document.querySelector<HTMLElement>('.response-container');
    if (!userContainer || !responseContainer) throw new Error('test DOM setup failed');
    Object.defineProperty(userContainer, 'offsetTop', { value: 0, configurable: true });
    Object.defineProperty(responseContainer, 'offsetTop', { value: 100, configurable: true });

    const openSpy = vi.spyOn(window, 'open').mockReturnValue({} as Window);
    mountFork();
    vi.advanceTimersByTime(1000);
    await flushMicrotasks();

    document.querySelector<HTMLElement>('.gv-fork-btn')?.click();
    confirmDriver.answer('Fork');
    await flushMicrotasks();

    expect(openSpy).not.toHaveBeenCalled();
    expect(vi.mocked(browser.storage.local.set)).not.toHaveBeenCalledWith(
      expect.objectContaining({ gvPendingFork: expect.anything() }),
    );
    openSpy.mockRestore();
  });

  it('links a manual Markdown fork when the new conversation starts inside the upload window', async () => {
    window.history.replaceState({}, '', '/app');
    document.body.innerHTML = `
      <main>
        <div class="text-input-field"><rich-textarea>
          <div id="chat-input" contenteditable="true"></div>
        </rich-textarea><button id="send" aria-label="Send">Send</button></div>
      </main>
    `;
    const uploadInput = document.querySelector<HTMLElement>('#chat-input');
    if (!uploadInput) {
      throw new Error('test DOM setup failed');
    }
    Object.defineProperty(uploadInput, 'getBoundingClientRect', {
      value: () => ({ height: 24 }),
      configurable: true,
    });
    Object.defineProperty(document, 'execCommand', {
      value: vi.fn().mockReturnValue(false),
      configurable: true,
    });

    vi.mocked(browser.storage.local.get).mockResolvedValue({
      gvPendingFork: {
        sourceConversationId: 'conv-source',
        sourceTurnId: 'u-2',
        sourceUrl: `${location.origin}/app/conv-source`,
        sourceTitle: 'Source',
        forkGroupId: 'group-1',
        sourceForkIndex: 0,
        nextForkIndex: 1,
        markdown: '# Source\n\nmanual context',
        mode: 'fileUpload',
        filename: 'gemini-voyager-fork-source.md',
        createdAt: Date.now() - 30000,
      },
    });

    sendMessageMock.mockImplementation(
      (
        rawMessage: unknown,
        callback: (response: { ok: boolean; [key: string]: unknown }) => void,
      ) => {
        const message = rawMessage as { type?: string };
        if (message.type === 'gv.fork.add') {
          callback({ ok: true, added: true });
          return;
        }
        callback({ ok: true, nodes: [] });
      },
    );

    mountFork();
    await flushMicrotasks();

    const input = document.querySelector<HTMLElement>('#chat-input');
    const hint = () => toastDriver.all()[0];
    expect(input?.textContent).toContain('gemini-voyager-fork-source.md');
    expect(input?.textContent).toContain('context from the previous conversation');
    expect(input?.textContent).toContain('New request:');
    expect(input?.textContent).not.toContain('manual context');
    expect(input?.textContent).not.toContain('best practices');
    expect(input?.textContent).not.toContain('Anthropic');
    expect(input?.textContent).not.toContain('OpenAI');
    expect(hint().message).toContain('gemini-voyager-fork-source.md');
    expect(hint().detail).toBe('01:30');
    expect(vi.mocked(browser.storage.local.remove)).toHaveBeenCalledWith('gvPendingFork');

    vi.advanceTimersByTime(1000);
    expect(hint().detail).toBe('01:29');

    const sentText = input!.textContent!;
    const sendButton = document.querySelector<HTMLButtonElement>('#send')!;
    Object.defineProperty(sendButton, 'offsetParent', { value: document.body, configurable: true });
    sendButton.click();
    window.history.pushState({}, '', '/app/conv-new');
    const user = document.createElement('div');
    user.className = 'user-query-container';
    user.textContent = sentText;
    document.querySelector('main')!.append(user);
    vi.advanceTimersByTime(500);
    for (let i = 0; i < 4; i++) {
      await flushMicrotasks();
    }

    const addPayloads = sendMessageMock.mock.calls
      .map(([rawMessage]) => rawMessage as { type?: string; payload?: ForkNode })
      .filter((message) => message.type === 'gv.fork.add')
      .map((message) => message.payload);

    expect(addPayloads).toHaveLength(2);
    expect(addPayloads[0]?.conversationId).toBe('conv-source');
    expect(addPayloads[0]?.turnId).toBe('u-2');
    expect(addPayloads[1]?.conversationId).toBe('conv-new');
    expect(addPayloads[1]?.turnId).toBe('u-0');
    expect(toastDriver.all()).toEqual([]);
  });
});
