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

import { showStopButton } from './pageFixture';

const toast = vi.hoisted(() => ({ showIfNeeded: vi.fn(), stop: vi.fn() }));
vi.mock('@/features/plugins/responseNotification/foregroundCompletionToast', () => ({
  createForegroundCompletionToast: () => toast,
}));

const SOURCE = 'gemini-voyager-response-complete-observer';
const LINK = 'http://googleusercontent.com/action_card_content/abc123';
const PROMPT = '列出 /tmp 下的文件';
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

function chat(): HTMLElement {
  return document.getElementById('chat')!;
}

function add(html: string): void {
  chat().insertAdjacentHTML('beforeend', html);
}

/** The user presses a card button: Gemini disables the card and inserts the label turn. */
function press(label: string): void {
  chat()
    .querySelectorAll('remy-confirmation-card-v2 .button-row button')
    .forEach((button) => button.setAttribute('aria-disabled', 'true'));
  add(userTurn(label));
}

async function start(html: string, before = '', after = '') {
  document.body.innerHTML = `${before}<main id="chat">${html}</main>${after}<textarea></textarea>`;
  const { createResponseNotificationRun } = await import('../index');
  const run = createResponseNotificationRun();
  await run.ready;
  cleanup = run.stop;
}

/** The user types in the composer, so the next bubble belongs to this send. */
function type(): void {
  document.querySelector('textarea')!.dispatchEvent(new Event('input', { bubbles: true }));
}

/** Mutation observers run in a microtask; flushing waits for them. */
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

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
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('background notifications around Gemini MCP approvals', () => {
  it('does not announce a turn that stops at an approval card', async () => {
    await start(userTurn(PROMPT));
    post('request-start', 1, PROMPT);
    add(modelTurn(approvalCard(TWO_BUTTON)));
    post('request-complete', 1);
    expect(notifications()).toEqual([]);
  });

  it.each([
    ['the link Gemini shows briefly', TWO_BUTTON, LINK],
    ['a 2-button label', TWO_BUTTON, '允许'],
    ['a 3-button label', THREE_BUTTON, '始终允许'],
  ] as const)('shows the prompt before the approval, not %s', async (_name, labels, bubble) => {
    await start(userTurn(PROMPT) + modelTurn(approvalCard(labels)));
    press(bubble);
    post('request-start', 2, LINK);
    add(modelTurn('<p>/tmp 下有 3 个文件</p>', true));
    post('request-complete', 2);
    expect(notifications()).toEqual([PROMPT]);
  });

  it('waits for the reply when the stream ends before it renders after a card-only turn', async () => {
    await start(userTurn(PROMPT) + modelTurn(approvalCard(TWO_BUTTON)));
    press('允许');
    post('request-start', 2, LINK);
    post('request-complete', 2);
    await flush();
    expect(notifications()).toEqual([]);
    add(modelTurn('<p>/tmp 下有 3 个文件</p>', true));
    await vi.waitFor(() => expect(notifications()).toEqual([PROMPT]));
  });

  it('announces a reply that fills the empty placeholder mounted before the request', async () => {
    await start(userTurn(PROMPT) + modelTurn(approvalCard(TWO_BUTTON)));
    press('允许');
    add('<model-response><div class="response-container"></div></model-response>');
    post('request-start', 2, LINK);
    post('request-complete', 2);
    await flush();
    expect(notifications()).toEqual([]);
    // Gemini fills the same element rather than mounting a new one.
    const replies = chat().querySelectorAll('model-response');
    replies[replies.length - 1].innerHTML = modelTurn('<p>/tmp 下有 3 个文件</p>', true).replace(
      /^\s*<model-response>|<\/model-response>\s*$/g,
      '',
    );
    await vi.waitFor(() => expect(notifications()).toEqual([PROMPT]));
  });

  it('does not announce the next card when the stream ends before it renders', async () => {
    await start(userTurn(PROMPT) + modelTurn(approvalCard(TWO_BUTTON)));
    press('允许');
    post('request-start', 2, LINK);
    post('request-complete', 2);
    await flush();
    add(modelTurn(approvalCard(THREE_BUTTON)));
    await flush();
    await flush();
    expect(notifications()).toEqual([]);
    press('始终允许');
    post('request-start', 3, LINK);
    post('request-complete', 3);
    add(modelTurn('<p>完成</p>', true));
    await vi.waitFor(() => expect(notifications()).toEqual([PROMPT]));
  });

  it('still shows a typed "允许" with no card before it, even with an MCP chat in a hidden main', async () => {
    await start(
      userTurn('我可以问你问题吗') + modelTurn('<p>当然</p>', true),
      `<main hidden>${userTurn(PROMPT) + modelTurn(approvalCard(TWO_BUTTON))}</main>`,
    );
    type();
    add(userTurn('允许'));
    post('request-start', 3, '允许');
    add(modelTurn('<p>好的</p>', true));
    post('request-complete', 3);
    expect(notifications()).toEqual(['允许']);
  });
});

describe('a hidden MCP chat mounted after the active chat', () => {
  const HIDDEN = `<main hidden>${userTurn('隐藏对话的问题') + modelTurn(approvalCard(TWO_BUTTON))}</main>`;

  it('does not hold back an ordinary reply in the active chat', async () => {
    await start(userTurn('之前的问题') + modelTurn('<p>之前的回答</p>', true), '', HIDDEN);
    type();
    add(userTurn('普通问题'));
    post('request-start', 1, '普通问题');
    add(modelTurn('<p>普通回答</p>', true));
    post('request-complete', 1);
    // The hidden chat's later prompt must not veto this send's prompt and empty the body.
    expect(notifications()).toEqual(['普通问题']);
  });

  it('shows the active chat prompt when a request carries no protocol prompt', async () => {
    await start(userTurn('之前的问题') + modelTurn('<p>之前的回答</p>', true), '', HIDDEN);
    type();
    add(userTurn('普通问题'));
    post('request-start', 1);
    add(modelTurn('<p>普通回答</p>', true));
    post('request-complete', 1);
    expect(notifications()).toEqual(['普通问题']);
  });

  it('shows the active chat prompt when an approval request starts before its bubble mounts', async () => {
    await start(userTurn(PROMPT) + modelTurn(approvalCard(TWO_BUTTON)), '', HIDDEN);
    chat()
      .querySelectorAll('remy-confirmation-card-v2 .button-row button')
      .forEach((button) => button.setAttribute('aria-disabled', 'true'));
    post('request-start', 2, LINK);
    add(userTurn('允许') + modelTurn('<p>/tmp 下有 3 个文件</p>', true));
    post('request-complete', 2);
    expect(notifications()).toEqual([PROMPT]);
  });
});

describe('foreground completion around Gemini MCP approvals', () => {
  it('never completes a turn that stopped for approval, even after Deny answers its card', async () => {
    vi.useFakeTimers();
    vi.mocked(document.hasFocus).mockReturnValue(true);
    await start(userTurn('之前的问题') + modelTurn('<p>之前的回答</p>', true));
    type();
    add(userTurn(PROMPT));
    const stop = showStopButton();
    await vi.advanceTimersByTimeAsync(500);
    add(modelTurn(`<p>我先读取目录。</p>${approvalCard(TWO_BUTTON)}`, true));
    stop.remove();
    await vi.advanceTimersByTimeAsync(5000);
    // Deny sends no request and renders nothing new; the card just becomes disabled.
    chat()
      .querySelectorAll('remy-confirmation-card-v2 .button-row button')
      .forEach((button) => {
        button.setAttribute('aria-disabled', 'true');
        button.classList.add('mat-mdc-button-disabled');
      });
    await vi.advanceTimersByTimeAsync(5000);
    expect(toast.showIfNeeded).not.toHaveBeenCalled();
    expect(notifications()).toEqual([]);
  });
});
