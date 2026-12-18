import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  approvalCard,
  modelTurn,
  THREE_BUTTON,
  TWO_BUTTON,
  userTurn,
} from '@/core/gemini/__tests__/mcpApprovalFixture';

import { TimelineTurns } from '../TimelineTurns';

const SELECTOR = '.user-query-bubble-with-background';
const LINK = 'http://googleusercontent.com/action_card_content/abc123';

function place(container: HTMLElement): HTMLElement[] {
  const prompts = Array.from(container.querySelectorAll<HTMLElement>(SELECTOR));
  prompts.forEach((prompt, index) => {
    const top = index * 100;
    vi.spyOn(prompt, 'getBoundingClientRect').mockReturnValue({ top } as DOMRect);
  });
  return prompts;
}

function plan(html: string) {
  document.body.innerHTML = `<main>${html}</main>`;
  const container = document.querySelector('main')!;
  const prompts = place(container);
  const turns = new TimelineTurns();
  return { prompts, markers: turns.commit(turns.plan(container, SELECTOR)) };
}

describe('timeline skips Gemini MCP approval turns', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('leaves out 2-button, 3-button and link presses, including one after a card-less turn', () => {
    const { prompts, markers } = plan(
      [
        userTurn('列出 /tmp 下的文件'),
        modelTurn(approvalCard(TWO_BUTTON, { clicked: true })),
        userTurn('允许'),
        modelTurn(approvalCard(THREE_BUTTON, { clicked: true })),
        userTurn('始终允许'),
        // Gemini sometimes renders no card for the next call.
        modelTurn(''),
        userTurn('允许'),
        modelTurn(''),
        userTurn(LINK),
        modelTurn('<p>/tmp 下有 3 个文件</p>', true),
        userTurn('谢谢'),
        modelTurn('<p>不客气</p>', true),
      ].join(''),
    );
    expect(markers.map((marker) => marker.summary)).toEqual(['列出 /tmp 下的文件', '谢谢']);
    expect(markers.map((marker) => marker.baseN)).toEqual([0, 1]);
    // Approval turns keep their slot, so positional ids of later prompts do not move.
    expect(markers.map((marker) => marker.id)).toEqual(['u-0', 'u-5']);
    expect(prompts[2].dataset.turnId).toBe('u-2');
  });

  it('keeps a typed "允许" when no approval card is on the page', () => {
    const { markers } = plan(
      [userTurn('我可以问你问题吗'), modelTurn('<p>当然</p>', true), userTurn('允许')].join(''),
    );
    expect(markers.map((marker) => marker.summary)).toEqual(['我可以问你问题吗', '允许']);
  });
});
