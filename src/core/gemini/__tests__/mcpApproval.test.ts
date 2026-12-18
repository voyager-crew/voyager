import { beforeEach, describe, expect, it } from 'vitest';

import {
  findGeminiMcpApprovalTurns,
  hasGeminiAnswerContent,
  isAwaitingGeminiMcpApproval,
  isGeminiMcpApprovalLink,
} from '../mcpApproval';
import {
  approvalCard,
  modelTurn,
  reactModelTurn,
  THREE_BUTTON,
  TWO_BUTTON,
  userTurn,
} from './mcpApprovalFixture';

const LINK = 'http://googleusercontent.com/action_card_content/abc123';

/** Pairs each user-query with the model-response after it, as the readers do. */
function approvals(root: ParentNode = document): string[] {
  const users = Array.from(root.querySelectorAll('user-query'));
  const replyOf = (user: Element) =>
    user.nextElementSibling?.localName === 'model-response' ? user.nextElementSibling : null;
  const found = findGeminiMcpApprovalTurns(
    users,
    replyOf,
    (user) => user.textContent?.trim() ?? '',
    root,
  );
  return users.map((user) => `${found.has(user) ? '-' : '+'}${user.textContent?.trim()}`);
}

describe('Gemini MCP approval turns', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('recognizes the action_card_content link Gemini sends for a button press', () => {
    expect(isGeminiMcpApprovalLink(LINK)).toBe(true);
    expect(
      isGeminiMcpApprovalLink(' https://www.googleusercontent.com/action_card_content/x '),
    ).toBe(true);
    expect(isGeminiMcpApprovalLink(`see ${LINK}`)).toBe(false);
    expect(isGeminiMcpApprovalLink('http://googleusercontent.com/image_collection/1')).toBe(false);
    // The link alone is proof, with no card on the page.
    document.body.innerHTML = userTurn('你好') + modelTurn('<p>你好</p>') + userTurn(LINK);
    expect(approvals()).toEqual(['+你好', `-${LINK}`]);
  });

  it('takes labels only from cards since the last real prompt, through card-less turns', () => {
    document.body.innerHTML = [
      userTurn('列出 /tmp'),
      modelTurn(approvalCard(TWO_BUTTON, { clicked: true })),
      userTurn('允许'),
      modelTurn(approvalCard(THREE_BUTTON, { clicked: true })),
      userTurn(' 始终允许 '),
      modelTurn(''),
      userTurn('允许一次'),
      modelTurn('<p>/tmp 下有 3 个文件</p>'),
      // The chain ended with an answer: a typed label is a prompt again.
      userTurn('允许'),
      modelTurn('<p>允许什么？</p>'),
    ].join('');
    expect(approvals()).toEqual(['+列出 /tmp', '-允许', '-始终允许', '-允许一次', '+允许']);
  });

  it('keeps a typed label when no card precedes it, even with an MCP chat elsewhere', () => {
    document.body.innerHTML = `
      <main hidden id="old">${userTurn('列出') + modelTurn(approvalCard(TWO_BUTTON)) + userTurn('允许')}</main>
      <main id="now">${userTurn('我可以问你吗') + modelTurn('<p>当然</p>') + userTurn('允许')}</main>`;
    expect(approvals(document.getElementById('now')!)).toEqual(['+我可以问你吗', '+允许']);
  });

  it('ignores controls outside the decision row, such as the expand button', () => {
    document.body.innerHTML =
      userTurn('列出') + modelTurn(approvalCard(TWO_BUTTON)) + userTurn('展开');
    expect(approvals()).toEqual(['+列出', '+展开']);
  });

  it('treats a turn that stops at a card as waiting, and an answer with a used card as done', () => {
    document.body.innerHTML = [
      modelTurn(approvalCard(TWO_BUTTON)),
      modelTurn(approvalCard(THREE_BUTTON, { clicked: true })),
      modelTurn(`<p>我先读取文件。</p>${approvalCard(TWO_BUTTON)}`),
      modelTurn(`<p>文件内容如下</p>${approvalCard(TWO_BUTTON, { clicked: true })}`),
      modelTurn('<p>普通回答</p>', true),
    ].join('');
    const responses = Array.from(document.querySelectorAll('model-response'));
    expect(responses.map(isAwaitingGeminiMcpApproval)).toEqual([true, true, true, false, false]);
    expect(isAwaitingGeminiMcpApproval(null)).toBe(false);
  });

  it('does not count action bar text or icons as answer content on the React frontend', () => {
    document.body.innerHTML =
      reactModelTurn(approvalCard(TWO_BUTTON, { clicked: true })) +
      reactModelTurn('<div class="markdown"><p>答案</p></div>');
    const [card, answer] = Array.from(document.querySelectorAll('section'));
    expect(hasGeminiAnswerContent(card)).toBe(false);
    expect(isAwaitingGeminiMcpApproval(card)).toBe(true);
    expect(hasGeminiAnswerContent(answer)).toBe(true);
  });
});
