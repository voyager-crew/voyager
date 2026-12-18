// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://gemini.google.com/app" }
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { type GeminiHarness, createGeminiHarness } from './geminiHarness';
import { mountGeminiPage } from './geminiPageFixture';
import { untilSettled } from './siteHarness';

vi.mock('@/core/utils/userEvent', () => ({ isUserEvent: vi.fn(() => false) }));

let bridge: GeminiHarness;

beforeEach(() => {
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
  });
  Object.defineProperty(document, 'visibilityState', {
    value: 'visible',
    configurable: true,
  });
});

afterEach(() => {
  const running = bridge?.runtime.runningTaskId;
  if (running) bridge.runtime.abort(running);
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const boxed = <T extends HTMLElement>(el: T): T => {
  el.getBoundingClientRect = () =>
    ({
      width: 300,
      height: 24,
      top: 0,
      left: 0,
      right: 300,
      bottom: 24,
    }) as DOMRect;
  return el;
};

function el(html: string): HTMLElement {
  const host = document.createElement('div');
  host.innerHTML = html;
  return boxed(host.firstElementChild as HTMLElement);
}

/**
 * Live Chrome: `.response-footer` mounts with the reply as `animated` and turns `complete`
 * when it ends, and the stop button can go about 600 ms before that. The markdown panel
 * is `aria-busy` while it streams. A streaming reply keeps growing.
 */
function mountStreaming(footer: 'animated' | 'complete') {
  mountGeminiPage({
    route: '/app/conv-mid',
    turns: [
      {
        id: 'r-mid',
        userText: 'Reply with a table.',
        assistantText: 'Partial',
      },
    ],
  });
  const reply = document.querySelector<HTMLElement>('#r-mid model-response')!;
  const content = boxed(reply.querySelector<HTMLElement>('message-content')!);
  content.className = 'markdown markdown-main-panel';
  content.setAttribute('aria-busy', 'true');
  reply.append(el(`<div class="response-footer ${footer}"> </div>`));
  if (footer === 'animated') {
    const p = content.querySelector('p') ?? content;
    setInterval(() => p.append(' more'), 200);
  }
  return { reply, content };
}

const stillGenerating = {
  ok: false,
  error: { code: 'unverified', details: { reason: 'still-generating' } },
};

async function read() {
  bridge = createGeminiHarness();
  bridge.start('turns.read', { conversationId: 'conv-mid', latest: true });
  await untilSettled(() => Boolean(bridge.outcome()));
  return bridge.outcome();
}

describe('Gemini reply still streaming without a stop button', () => {
  it('turns.read and turns.waitReply do not take the animated footer as finished', async () => {
    mountStreaming('animated');
    expect(await read()).toMatchObject(stillGenerating);
    bridge.start('turns.waitReply', {
      conversationId: 'conv-mid',
      afterUserTurnKey: 'r-mid:user',
      stableMs: 200,
    });
    await vi.advanceTimersByTimeAsync(8_000);
    expect(bridge.outcome()).toBeUndefined();
  });

  it.each([
    [
      'a .code-block decoration',
      '<div class="code-block"><div class="code-block-decoration"><button aria-label="Copy code">c</button></div></div>',
    ],
    ['a table', '<table-block><button aria-label="Copy table">c</button></table-block>'],
    ['a table (zh)', '<table-block><button aria-label="复制表格">c</button></table-block>'],
    [
      'a generated image',
      '<generated-image><button aria-label="Copy image">c</button></generated-image>',
    ],
  ])('ignores the Copy button of %s inside the body', async (_name, html) => {
    const { content } = mountStreaming('animated');
    const part = el(html);
    part.querySelectorAll('button').forEach((b) => boxed(b));
    content.append(part);
    expect(await read()).toMatchObject(stillGenerating);
  });

  it('ignores a Copy button in the thoughts panel', async () => {
    const { reply } = mountStreaming('animated');
    const thoughts = el('<model-thoughts><button aria-label="Copy">c</button></model-thoughts>');
    boxed(thoughts.querySelector('button')!);
    reply.prepend(thoughts);
    expect(await read()).toMatchObject(stillGenerating);
  });
});

describe('Gemini thinking and progress markers next to a complete footer', () => {
  it.each([
    ['busy thoughts', '<model-thoughts aria-busy="true">t</model-thoughts>'],
    ['thinking thoughts', '<model-thoughts data-thinking="true">t</model-thoughts>'],
    ['a busy progress bar', '<div role="progressbar" aria-busy="true"></div>'],
    ['a thinking avatar', '<bard-avatar class="thinking"></bard-avatar>'],
  ])('keeps %s as still writing', async (_name, html) => {
    const { reply } = mountStreaming('complete');
    reply.prepend(el(html));
    expect(await read()).toMatchObject(stillGenerating);
  });

  it('reads the reply once only the markdown panel stays busy', async () => {
    mountStreaming('complete');
    expect(await read()).toMatchObject({
      ok: true,
      data: { markdown: 'Partial' },
    });
  });
});
