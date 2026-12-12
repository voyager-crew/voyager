import './forkPage';
import { describe, expect, it, vi } from 'vitest';

import type { ForkNode } from '@/core/types/fork';
import { confirmDriver } from '@/tests/confirmDriver';

import { mountFork, stopFork, sendMessageMock, flushMicrotasks } from './forkPage';

describe('fork controls and branch indicators', () => {
  it('keeps fork controls out of flow with a visibility-only focus reveal', () => {
    window.history.replaceState({}, '', '/app/conv-source');
    document.body.innerHTML = '<div class="user-query-container">A user message</div>';
    mountFork();
    vi.advanceTimersByTime(1000);

    const button = document.querySelector<HTMLButtonElement>('.gv-fork-btn')!;
    const hidden = getComputedStyle(button);
    expect(hidden.display).toBe('inline-flex');
    expect(hidden.position).toBe('absolute');
    expect(hidden.opacity).toBe('0');
    expect(hidden.visibility).toBe('hidden');
    expect(hidden.pointerEvents).toBe('none');
    expect(hidden.right).toBe('calc(100% + 8px)');

    // jsdom does not recompute pseudo-class styles on focus; inspect parsed rules.
    const sheet = (document.getElementById('gemini-voyager-fork-style') as HTMLStyleElement).sheet!;
    const reveal = Array.from(sheet.cssRules).find(
      (rule): rule is CSSStyleRule =>
        rule instanceof CSSStyleRule && rule.selectorText.includes('.gv-fork-btn:focus-visible'),
    )!;
    expect(reveal.selectorText.split(',').map((selector) => selector.trim())).toContain(
      '.user-query-bubble-with-background:hover .gv-fork-btn',
    );
    expect(reveal.style.getPropertyValue('display')).toBe('');
    expect(reveal.style.getPropertyValue('opacity')).toBe('1');
    expect(reveal.style.getPropertyValue('visibility')).toBe('visible');
    expect(reveal.style.getPropertyValue('pointer-events')).toBe('auto');

    document.body.classList.add('gv-rtl');
    expect(getComputedStyle(button).left).toBe('calc(100% + 8px)');
  });

  it('anchors fork button beside the native copy button when available', () => {
    document.body.innerHTML = `
      <main>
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
      </main>
    `;

    const userContainer = document.querySelector<HTMLElement>('.user-query-container');
    const responseContainer = document.querySelector<HTMLElement>('.response-container');
    expect(userContainer).not.toBeNull();
    expect(responseContainer).not.toBeNull();

    Object.defineProperty(userContainer!, 'offsetTop', { value: 0, configurable: true });
    Object.defineProperty(responseContainer!, 'offsetTop', { value: 100, configurable: true });

    mountFork();
    vi.advanceTimersByTime(1000);

    const forkButton = document.querySelector<HTMLElement>('.gv-fork-btn');
    expect(forkButton).not.toBeNull();
    expect(forkButton?.parentElement?.id).toBe('copy-anchor');
  });

  it('a stopped run does not leave fork buttons behind', () => {
    window.history.replaceState({}, '', '/app/conv-source');
    document.body.innerHTML = '<div class="user-query-container">A user message</div>';

    mountFork();
    stopFork();
    vi.advanceTimersByTime(1000);

    expect(document.querySelector('.gv-fork-btn')).toBeNull();
  });

  it('dismisses controls from delayed setup after the feature restarts', async () => {
    window.history.replaceState({}, '', '/app/conv-source');
    document.body.innerHTML = '<div class="user-query-container">A user message</div>';
    sendMessageMock.mockImplementation(
      (_message: unknown, callback: (response: unknown) => void) => {
        callback({ ok: true, nodes: [] });
      },
    );

    mountFork();
    stopFork();
    mountFork();
    vi.advanceTimersByTime(1000);
    await flushMicrotasks();

    document.querySelector<HTMLElement>('.gv-fork-btn')!.click();
    expect(confirmDriver.isOpen()).toBe(true);
    confirmDriver.pressOutside();
    expect(confirmDriver.isOpen()).toBe(false);

    document.querySelector<HTMLElement>('.gv-fork-btn')!.click();
    stopFork();
    expect(confirmDriver.isOpen()).toBe(false);
    expect(document.querySelector('.gv-fork-btn')).toBeNull();
  });

  it('avoids duplicate branch indicator groups when concurrent refreshes happen', async () => {
    window.history.replaceState({}, '', '/app/conv-source');
    document.body.innerHTML = `
      <main>
        <a href="/app/conv-source">source</a>
        <a href="/app/conv-fork">fork</a>
        <div class="conversation-container" id="6060606060606060">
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
    const host = document.querySelector<HTMLElement>('.user-query-bubble-with-background');
    if (!userContainer || !responseContainer || !host) {
      throw new Error('test DOM setup failed');
    }

    Object.defineProperty(userContainer, 'offsetTop', { value: 0, configurable: true });
    Object.defineProperty(responseContainer, 'offsetTop', { value: 100, configurable: true });

    const sourceNode: ForkNode = {
      turnId: 's-6060606060606060',
      conversationId: 'conv-source',
      conversationUrl: 'https://gemini.google.com/app/conv-source',
      conversationTitle: 'Source',
      forkGroupId: 'group-1',
      forkIndex: 0,
      createdAt: 1,
    };
    const forkNode: ForkNode = {
      ...sourceNode,
      conversationId: 'conv-fork',
      conversationUrl: 'https://gemini.google.com/app/conv-fork',
      conversationTitle: 'Fork',
      forkIndex: 1,
      createdAt: 2,
    };

    sendMessageMock.mockImplementation(
      (
        rawMessage: unknown,
        callback: (response: { ok: boolean; [key: string]: unknown }) => void,
      ) => {
        const message = rawMessage as { type?: string };
        if (message.type === 'gv.fork.getForConversation') {
          callback({ ok: true, nodes: [sourceNode] });
          return;
        }
        if (message.type === 'gv.fork.getGroup') {
          setTimeout(() => {
            callback({ ok: true, nodes: [sourceNode, forkNode] });
          }, 1200);
          return;
        }
        callback({ ok: true });
      },
    );

    mountFork();

    // Initial setup injection.
    vi.advanceTimersByTime(1000);
    await flushMicrotasks();

    // Trigger a second concurrent refresh via mutation observer debounce.
    document.body.appendChild(document.createElement('div'));
    await flushMicrotasks();
    vi.advanceTimersByTime(500);
    await flushMicrotasks();

    // Allow both async indicator fetch rounds to finish.
    vi.advanceTimersByTime(3000);
    for (let i = 0; i < 6; i++) {
      await flushMicrotasks();
    }

    const sentTypes = sendMessageMock.mock.calls.map(
      ([rawMessage]) => (rawMessage as { type?: string }).type,
    );
    expect(sentTypes).toContain('gv.fork.getForConversation');
    expect(sentTypes).toContain('gv.fork.getGroup');

    expect(host.querySelectorAll('.gv-fork-indicator-group')).toHaveLength(1);
    expect(host.querySelectorAll('.gv-fork-indicator')).toHaveLength(2);
  });
});
