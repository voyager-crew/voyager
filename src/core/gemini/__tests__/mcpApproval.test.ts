import { beforeEach, describe, expect, it } from 'vitest';

import {
  createGeminiMcpApprovalTest,
  isAwaitingGeminiMcpApproval,
  isGeminiMcpApprovalLink,
} from '../mcpApproval';
import { approvalCard, modelTurn, THREE_BUTTON, TWO_BUTTON } from './mcpApprovalFixture';

const LINK = 'http://googleusercontent.com/action_card_content/abc123';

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
    expect(createGeminiMcpApprovalTest(document)(LINK)).toBe(true);
  });

  it.each([
    ['2-button', TWO_BUTTON, ['允许', '拒绝']],
    ['3-button', THREE_BUTTON, ['始终允许', '允许一次', '不允许']],
  ] as const)('reads %s card labels from the page', (_name, labels, pressed) => {
    document.body.innerHTML = modelTurn(approvalCard(labels, { clicked: true }));
    const isApproval = createGeminiMcpApprovalTest(document);
    for (const text of pressed) expect(isApproval(` ${text}\n`)).toBe(true);
    expect(isApproval('允许我问一个问题')).toBe(false);
  });

  it('keeps a typed label as a prompt when no card is on the page', () => {
    document.body.innerHTML = modelTurn('<p>普通回答</p>', true);
    expect(createGeminiMcpApprovalTest(document)('允许')).toBe(false);
  });

  it('treats a turn that stops at a card as waiting, not finished', () => {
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
});
