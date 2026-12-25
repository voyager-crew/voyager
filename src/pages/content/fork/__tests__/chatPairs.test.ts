import { describe, expect, it, vi } from 'vitest';

import { collectForkChatPairs, collectForkTurns } from '../chatPairs';

const extracted = vi.hoisted(() => ({ users: [] as Element[], replies: [] as Element[] }));
vi.mock(import('@/features/export/services/DOMContentExtractor'), async (importOriginal) => {
  const original = await importOriginal();
  return {
    ...original,
    createContentExtractor: (dialect) => {
      const extractor = original.createContentExtractor(dialect);
      return {
        ...extractor,
        extractUserContent: (element) => {
          extracted.users.push(element);
          return extractor.extractUserContent(element);
        },
        extractAssistantContent: (element) => {
          extracted.replies.push(element);
          return extractor.extractAssistantContent(element);
        },
      };
    },
  };
});

describe('collectForkChatPairs', () => {
  it('should collect user and assistant pairs from chat DOM', () => {
    document.body.innerHTML = `
      <main>
        <div class="user-query-container">
          <div class="user-query-bubble-with-background">user-1</div>
        </div>
        <div class="response-container">
          <div class="markdown-main-panel">assistant-1</div>
        </div>
        <div class="user-query-container">
          <div class="user-query-bubble-with-background">user-2</div>
        </div>
        <div class="response-container">
          <div class="markdown-main-panel">assistant-2</div>
        </div>
      </main>
    `;

    const userContainers = document.querySelectorAll<HTMLElement>('.user-query-container');
    const responseContainers = document.querySelectorAll<HTMLElement>('.response-container');
    Object.defineProperty(userContainers[0], 'offsetTop', { value: 0, configurable: true });
    Object.defineProperty(responseContainers[0], 'offsetTop', { value: 100, configurable: true });
    Object.defineProperty(userContainers[1], 'offsetTop', { value: 200, configurable: true });
    Object.defineProperty(responseContainers[1], 'offsetTop', { value: 300, configurable: true });

    const pairs = collectForkChatPairs();
    expect(pairs).toHaveLength(2);
    expect(pairs[0].user).toContain('user-1');
    expect(pairs[0].assistant).toContain('assistant-1');
    expect(pairs[1].user).toContain('user-2');
    expect(pairs[1].assistant).toContain('assistant-2');
    expect(pairs[0].turnId).toBe('u-0');
    expect(pairs[1].turnId).toBe('u-1');
  });

  it('pairs responses by DOM order when virtualized turns expose mixed offsets', () => {
    document.body.innerHTML = `
      <main>
        <div class="user-query-container">repeat prompt</div>
        <div class="response-container">assistant-1</div>
        <div class="user-query-container">repeat prompt</div>
        <div class="response-container">assistant-2</div>
        <div class="user-query-container">user-3</div>
        <div class="response-container">assistant-3</div>
      </main>
    `;

    const userContainers = document.querySelectorAll<HTMLElement>('.user-query-container');
    const responseContainers = document.querySelectorAll<HTMLElement>('.response-container');
    [0, 0, 200].forEach((offsetTop, index) => {
      Object.defineProperty(userContainers[index], 'offsetTop', { value: offsetTop });
    });
    [100, 100, 300].forEach((offsetTop, index) => {
      Object.defineProperty(responseContainers[index], 'offsetTop', { value: offsetTop });
    });

    const pairs = collectForkChatPairs();

    expect(pairs.map(({ user, assistant }) => ({ user, assistant }))).toEqual([
      { user: 'repeat prompt', assistant: 'assistant-1' },
      { user: 'repeat prompt', assistant: 'assistant-2' },
      { user: 'user-3', assistant: 'assistant-3' },
    ]);
  });

  it('keeps response ids stable when only a tail window is mounted', () => {
    document.body.innerHTML = `
      <main>
        <div class="conversation-container" id="6060606060606060">
          <div class="user-query-container">mounted turn 60</div>
          <div class="response-container">answer 60</div>
        </div>
        <div class="conversation-container" id="6161616161616161">
          <div class="user-query-container">mounted turn 61</div>
          <div class="response-container">answer 61</div>
        </div>
      </main>
    `;
    const positioned = document.querySelectorAll<HTMLElement>(
      '.user-query-container, .response-container',
    );
    positioned.forEach((element, index) => {
      Object.defineProperty(element, 'offsetTop', { value: index * 100, configurable: true });
    });

    const firstWindow = collectForkChatPairs().map((pair) => pair.turnId);
    document.querySelector('.conversation-container')?.remove();
    const remountedTail = collectForkChatPairs().map((pair) => pair.turnId);

    expect(firstWindow).toEqual(['s-6060606060606060', 's-6161616161616161']);
    expect(remountedTail).toEqual(['s-6161616161616161']);
  });

  it('lists the same turns for buttons without extracting the conversation', () => {
    // An attached image is the second prompt's only content, and the third turn is empty.
    document.body.innerHTML = `
      <main>
        <div class="user-query-container">prompt</div>
        <div class="response-container"><pre><code>answer</code></pre></div>
        <div class="user-query-container"><img src="https://example.org/a.png" alt="" /></div>
        <div class="response-container">about the image</div>
        <div class="user-query-container"></div>
        <div class="user-query-container">last prompt</div>
        <div class="response-container">last answer</div>
      </main>
    `;
    const pairs = collectForkChatPairs();
    extracted.users.length = 0;
    extracted.replies.length = 0;

    const turns = collectForkTurns();

    expect(turns).toEqual(pairs.map(({ turnId, userElement }) => ({ turnId, userElement })));
    const users = [...document.querySelectorAll('.user-query-container')];
    expect(turns.map(({ userElement }) => users.indexOf(userElement))).toEqual([0, 1, 3]);
    // Only the two turns without plain text needed the full read.
    expect(extracted.users.map((element) => users.indexOf(element))).toEqual([1, 2]);
    expect(extracted.replies).toHaveLength(1);
  });
});
