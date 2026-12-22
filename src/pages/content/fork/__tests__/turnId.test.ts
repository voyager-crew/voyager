import { describe, expect, it } from 'vitest';

import {
  getLegacyTurnIndex,
  isServerTurnId,
  makeServerTurnId,
  makeStableTurnId,
  makeTurnId,
  normalizeTurnId,
  readServerTurnId,
} from '../turnId';

describe('turnId', () => {
  it('should create stable turn IDs from index', () => {
    expect(makeStableTurnId(0)).toBe('u-0');
    expect(makeStableTurnId(3)).toBe('u-3');
  });

  it('should normalize legacy hashed turn IDs', () => {
    expect(normalizeTurnId('u-0-abcd')).toBe('u-0');
    expect(normalizeTurnId('u-12-xyz')).toBe('u-12');
  });

  it('should keep non-user turn IDs unchanged', () => {
    expect(normalizeTurnId('custom-id')).toBe('custom-id');
  });

  it('derives a stable id from Gemini response containers', () => {
    const container = document.createElement('div');
    container.className = 'conversation-container';
    container.id = 'B6EB23222C6B10A2';
    const turn = document.createElement('div');
    container.appendChild(turn);

    expect(readServerTurnId(turn)).toBe('s-b6eb23222c6b10a2');
    expect(makeTurnId(turn, 60)).toBe('s-b6eb23222c6b10a2');
    expect(isServerTurnId('s-b6eb23222c6b10a2')).toBe(true);
  });

  /** The React frontend (#1113): no container, the id sits on the prompt's reply. */
  const reactPrompts = (turns: string) => {
    document.body.innerHTML = `<div data-chat-scrollport><article>${turns}</article></div>`;
    return Array.from(document.querySelectorAll('section[data-test-id="user-query"]'));
  };
  const prompt = '<section data-test-id="user-query"><p>Question</p></section>';
  const reply = (id?: string) =>
    '<section data-test-id="model-response">' +
    `<div${id === undefined ? '' : ` data-model-response-turn-id="${id}"`}>Answer</div></section>`;

  it('derives the same id from the reply of a React prompt', () => {
    const [first, second] = reactPrompts(
      prompt + reply('r_b6eb23222c6b10a2') + prompt + reply('r_1111111111111111'),
    );

    expect(readServerTurnId(first)).toBe('s-b6eb23222c6b10a2');
    expect(makeTurnId(second, 1)).toBe('s-1111111111111111');
  });

  it.each([
    ['has no reply yet', ''],
    ['has a reply without an id yet', reply()],
    ['has an empty reply id', reply('')],
    ['has replies naming two ids', reply('r_1111111111111111') + reply('r_2222222222222222')],
    ['has a reply id in another format', reply('draft_1234')],
  ])('keeps the positional id when a React prompt %s', (_case, replies) => {
    // The next turn has an id, which must not be lent to this one.
    const [first] = reactPrompts(prompt + replies + prompt + reply('r_3333333333333333'));

    expect(readServerTurnId(first)).toBeNull();
    expect(makeTurnId(first, 0)).toBe('u-0');
  });

  it('normalizes response ids from either RPC or DOM form', () => {
    expect(makeServerTurnId('r_b6eb23222c6b10a2')).toBe('s-b6eb23222c6b10a2');
    expect(makeServerTurnId('b6eb23222c6b10a2')).toBe('s-b6eb23222c6b10a2');
    expect(makeServerTurnId('not-a-response-id')).toBeNull();
  });

  it('reads only legacy positional indexes and keeps a safe fallback', () => {
    expect(getLegacyTurnIndex('u-60')).toBe(60);
    expect(getLegacyTurnIndex('u-60-old-hash')).toBe(60);
    expect(getLegacyTurnIndex('u-60~ccontent-hash')).toBe(60);
    expect(getLegacyTurnIndex('s-b6eb23222c6b10a2')).toBeNull();
    expect(makeTurnId(document.createElement('div'), 60)).toBe('u-60');
  });
});
