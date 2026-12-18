// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://gemini.google.com/app/chat-a" }
import { type Mock, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  approvalCard,
  modelTurn,
  THREE_BUTTON,
  TWO_BUTTON,
  userTurn,
} from '@/core/gemini/__tests__/mcpApprovalFixture';
import { StorageKeys } from '@/core/types/common';

vi.mock('@/features/plugins/responseNotification/foregroundCompletionToast', () => ({
  createForegroundCompletionToast: () => ({ showIfNeeded: vi.fn(), stop: vi.fn() }),
}));

const SOURCE = 'gemini-voyager-response-complete-observer';
const LINK = 'http://googleusercontent.com/action_card_content/abc123';
let cleanup: (() => void) | null = null;

function post(type: 'request-start' | 'request-complete', requestId: number, prompt?: string) {
  const event = new MessageEvent('message', {
    data: {
      source: SOURCE,
      type,
      payload: { requestId, shouldNotify: true, outcome: 'success', prompt },
    },
  });
  Object.defineProperty(event, 'source', { value: window });
  window.dispatchEvent(event);
}

function notifications(): string[] {
  return (chrome.runtime.sendMessage as unknown as Mock).mock.calls
    .filter(([message]) => message?.type === 'gv.responseComplete.notify')
    .map(([message]) => message.payload.userPrompt);
}

async function start(html: string) {
  document.body.innerHTML = html;
  const { createResponseNotificationRun } = await import('../index');
  const run = createResponseNotificationRun();
  await run.ready;
  cleanup = run.stop;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.resetModules();
  (chrome.storage.sync.get as unknown as Mock).mockResolvedValue({
    [StorageKeys.RESPONSE_COMPLETE_NOTIFICATION_ENABLED]: true,
  });
  (chrome.runtime.sendMessage as unknown as Mock).mockResolvedValue({ ok: true });
  // A background tab: completion goes straight to the system notification.
  vi.spyOn(document, 'hasFocus').mockReturnValue(false);
});

afterEach(() => {
  cleanup?.();
  cleanup = null;
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('response notifications around Gemini MCP approvals', () => {
  it('does not announce a turn that stops at an approval card', async () => {
    await start(userTurn('列出 /tmp 下的文件'));
    post('request-start', 1, '列出 /tmp 下的文件');
    document.body.insertAdjacentHTML('beforeend', modelTurn(approvalCard(TWO_BUTTON)));
    post('request-complete', 1);
    expect(notifications()).toEqual([]);
  });

  it.each([
    ['the link Gemini shows briefly', TWO_BUTTON, LINK],
    ['a 2-button label', TWO_BUTTON, '允许'],
    ['a 3-button label', THREE_BUTTON, '始终允许'],
  ] as const)('shows the prompt before the approval, not %s', async (_name, labels, bubble) => {
    await start(
      userTurn('列出 /tmp 下的文件') + modelTurn(approvalCard(labels, { clicked: true })),
    );
    document.body.insertAdjacentHTML('beforeend', userTurn(bubble));
    post('request-start', 2, LINK);
    document.body.insertAdjacentHTML('beforeend', modelTurn('<p>/tmp 下有 3 个文件</p>', true));
    post('request-complete', 2);
    expect(notifications()).toEqual(['列出 /tmp 下的文件']);
  });

  it('still shows a typed "允许" when no approval card is on the page', async () => {
    await start(
      '<textarea></textarea>' + userTurn('我可以问你问题吗') + modelTurn('<p>当然</p>', true),
    );
    // The user types in the composer, so the new bubble belongs to this send.
    document.querySelector('textarea')!.dispatchEvent(new Event('input', { bubbles: true }));
    document.body.insertAdjacentHTML('beforeend', userTurn('允许'));
    post('request-start', 3, '允许');
    document.body.insertAdjacentHTML('beforeend', modelTurn('<p>好的</p>', true));
    post('request-complete', 3);
    expect(notifications()).toEqual(['允许']);
  });
});
