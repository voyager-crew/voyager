// @vitest-environment-options { "url": "https://gemini.google.com/app" }
import './forkPage';
import { describe, expect, it, vi } from 'vitest';

import type { ForkNode } from '@/core/types/fork';

import { mountFork, sendMessageMock } from './forkPage';

/** Gemini's React frontend (#1113): the turn id sits on the reply, and can arrive late. */
describe('branch indicators on a React turn', () => {
  it('appear once the reply gets its id, with no other change to the page', async () => {
    window.history.replaceState({}, '', '/app/conv-source');
    document.body.innerHTML =
      '<a href="/app/conv-fork">fork</a><div data-chat-scrollport><article>' +
      '<section data-test-id="user-query"><p>user-1</p></section>' +
      '<section data-test-id="model-response"><div id="reply">assistant-1</div></section>' +
      '</article></div>';
    const node = (conversationId: string, forkIndex: number): ForkNode => ({
      turnId: 's-6060606060606060',
      conversationId,
      conversationUrl: `https://gemini.google.com/app/${conversationId}`,
      conversationTitle: conversationId,
      forkGroupId: 'group-1',
      forkIndex,
      createdAt: 1,
    });
    sendMessageMock.mockImplementation((message: unknown, callback: (value: unknown) => void) => {
      const nodes = [node('conv-source', 0)];
      if ((message as { type?: string }).type === 'gv.fork.getGroup')
        nodes.push(node('conv-fork', 1));
      callback({ ok: true, nodes });
    });
    mountFork();
    await vi.advanceTimersByTimeAsync(3000);
    expect(document.querySelector('.gv-fork-indicator')).toBeNull();

    document
      .querySelector('#reply')!
      .setAttribute('data-model-response-turn-id', 'r_6060606060606060');
    await vi.advanceTimersByTimeAsync(500);

    expect(
      document.querySelectorAll('section[data-test-id="user-query"] .gv-fork-indicator'),
    ).toHaveLength(2);
  });
});
