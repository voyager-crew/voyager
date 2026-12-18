import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  approvalCard,
  modelTurn,
  reactModelTurn,
  reactUserTurn,
  THREE_BUTTON,
  TWO_BUTTON,
  userTurn,
} from '@/core/gemini/__tests__/mcpApprovalFixture';

import { TimelineTurns } from '../TimelineTurns';

const SELECTOR = '.user-query-bubble-with-background';
const LINK = 'http://googleusercontent.com/action_card_content/abc123';

function place(container: HTMLElement, selector: string): HTMLElement[] {
  const prompts = Array.from(container.querySelectorAll<HTMLElement>(selector));
  prompts.forEach((prompt, index) => {
    vi.spyOn(prompt, 'getBoundingClientRect').mockReturnValue({ top: index * 100 } as DOMRect);
  });
  return prompts;
}

function plan(html: string, selector = SELECTOR, outer = '') {
  document.body.innerHTML = `${outer}<main id="now">${html}</main>`;
  const container = document.getElementById('now')!;
  const prompts = place(container, selector);
  const turns = new TimelineTurns();
  turns.observePreviews(container);
  const planned = turns.plan(container, selector);
  return { prompts, turns, planned, markers: turns.commit(planned) };
}

const TOOL_CHAIN = [
  userTurn('列出 /tmp 下的文件'),
  modelTurn(approvalCard(TWO_BUTTON, { clicked: true })),
  userTurn('允许'),
  modelTurn(approvalCard(THREE_BUTTON, { clicked: true })),
  userTurn('始终允许'),
  // Gemini sometimes renders no card for the next call.
  modelTurn(''),
  userTurn('允许一次'),
  modelTurn(''),
  userTurn(LINK),
  modelTurn('<p>/tmp 下有 3 个文件</p>', true),
];

describe('timeline skips Gemini MCP approval turns', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('leaves out 2-button, 3-button and link presses, including one after a card-less turn', () => {
    const { prompts, markers, planned } = plan(
      [...TOOL_CHAIN, userTurn('谢谢'), modelTurn('<p>不客气</p>', true)].join(''),
    );
    expect(markers.map((marker) => marker.summary)).toEqual(['列出 /tmp 下的文件', '谢谢']);
    expect(markers.map((marker) => marker.baseN)).toEqual([0, 1]);
    // Approval turns keep their slot, so positional ids of later prompts do not move.
    expect(markers.map((marker) => marker.id)).toEqual(['u-0', 'u-5']);
    expect(prompts[2].dataset.turnId).toBe('u-2');
    expect(planned.approvalCount).toBe(4);
    // The prompt's preview is the answer at the end of its tool calls, never a card.
    expect(markers[0].assistantSummary).toBe('/tmp 下有 3 个文件');
  });

  it('streams the newest reply into the marker that owns it', () => {
    const { turns, markers } = plan(TOOL_CHAIN.join(''));
    expect(markers.map((marker) => marker.summary)).toEqual(['列出 /tmp 下的文件']);
    expect(turns.lastReplyText()).toBe('/tmp 下有 3 个文件');
  });

  it('keeps a typed "允许" when no card precedes it, even with an MCP chat in a hidden main', () => {
    const { markers } = plan(
      [userTurn('我可以问你问题吗'), modelTurn('<p>当然</p>', true), userTurn('允许')].join(''),
      SELECTOR,
      `<main hidden>${TOOL_CHAIN.join('')}</main>`,
    );
    expect(markers.map((marker) => marker.summary)).toEqual(['我可以问你问题吗', '允许']);
  });

  it('plans no marker, but keeps the turns, when every mounted turn is an approval press', () => {
    const { planned } = plan(
      [modelTurn(approvalCard(TWO_BUTTON, { clicked: true })), userTurn(LINK)].join(''),
    );
    expect(planned.markers).toEqual([]);
    expect(planned.ids).toHaveLength(1);
    expect(planned.approvalCount).toBe(1);
  });

  it('keeps server ids of classic conversation containers', () => {
    const exchange = (id: string, user: string, model: string) =>
      `<div class="conversation-container" id="${id}">${user}${model}</div>`;
    const { markers } = plan(
      [
        exchange(
          'aaaaaaaa1',
          userTurn('列出'),
          modelTurn(approvalCard(TWO_BUTTON, { clicked: true })),
        ),
        exchange('bbbbbbbb2', userTurn('允许'), modelTurn('<p>结果</p>', true)),
        exchange('cccccccc3', userTurn('谢谢'), modelTurn('<p>不客气</p>', true)),
      ].join(''),
    );
    expect(markers.map((marker) => [marker.id, marker.summary])).toEqual([
      ['s-aaaaaaaa1', '列出'],
      ['s-cccccccc3', '谢谢'],
    ]);
  });

  it('works on the React frontend markup', () => {
    const { markers } = plan(
      [
        reactUserTurn('列出'),
        reactModelTurn(approvalCard(TWO_BUTTON, { clicked: true })),
        reactUserTurn('允许'),
        reactModelTurn('<div class="markdown"><p>结果</p></div>'),
      ].join(''),
      'section[data-test-id="user-query"]',
    );
    expect(markers.map((marker) => [marker.summary, marker.assistantSummary])).toEqual([
      ['列出', '结果'],
    ]);
  });
});

describe('Gemini timeline source with MCP approval turns', () => {
  it('counts only turns that get a marker, so boundary navigation does not refresh forever', async () => {
    localStorage.clear();
    document.body.innerHTML = `<main>${TOOL_CHAIN.join('')}${userTurn('谢谢')}</main>`;
    const { GeminiTimelineTurnSource } = await import('../GeminiTimelineTurnSource');
    const source = new GeminiTimelineTurnSource(false);
    await source.initialize(new AbortController().signal);
    const { markers } = source.read([]);
    expect(markers.map((marker) => marker.summary)).toEqual(['列出 /tmp 下的文件', '谢谢']);
    expect(source.count()).toBe(markers.length);
    source.stop();
  });
});
