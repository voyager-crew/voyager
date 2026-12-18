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
  Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
});

afterEach(() => {
  const running = bridge?.runtime.runningTaskId;
  if (running) bridge.runtime.abort(running);
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('Gemini turns.read after a finished reply', () => {
  // Live Chrome: after the stop button goes and the action row shows, the reply's
  // `div.markdown-main-panel` can keep `aria-busy="true"` in an unattended tab.
  function mountBusyReply(actions: boolean) {
    const page = mountGeminiPage({
      route: '/app/conv-busy',
      turns: [{ id: 'r-busy', userText: 'Reply with only PONG.', assistantText: 'PONG', actions }],
    });
    const content = document.querySelector<HTMLElement>('#r-busy message-content')!;
    content.className = 'markdown markdown-main-panel';
    content.setAttribute('aria-busy', 'true');
    content.getBoundingClientRect = () =>
      ({ width: 300, height: 24, top: 0, left: 0, right: 300, bottom: 24 }) as DOMRect;
    return { page, reply: document.querySelector<HTMLElement>('#r-busy model-response')! };
  }

  async function readBusy() {
    bridge = createGeminiHarness();
    bridge.start('turns.read', { conversationId: 'conv-busy', latest: true });
    await untilSettled(() => Boolean(bridge.outcome()));
    return bridge.outcome();
  }

  const stillGenerating = {
    ok: false,
    error: { code: 'unverified', details: { reason: 'still-generating' } },
  };

  it('treats aria-busy with an action row as generating while a stop button shows', async () => {
    const { page } = mountBusyReply(true);
    page.setStopMode(true);
    expect(await readBusy()).toMatchObject(stillGenerating);
  });

  it('does not take a code-block Copy button mid-stream for the reply action bar', async () => {
    const { reply } = mountBusyReply(false);
    const code = document.createElement('code-block');
    code.innerHTML = '<pre><code>x = 1</code></pre><button aria-label="Copy code">Copy</button>';
    reply.querySelector('message-content')!.append(code);
    expect(await readBusy()).toMatchObject(stillGenerating);
  });

  it('still honours a visible spinner next to the action bar', async () => {
    const { reply } = mountBusyReply(true);
    const spinner = document.createElement('mat-progress-spinner');
    spinner.getBoundingClientRect = () =>
      ({ width: 24, height: 24, top: 0, left: 0, right: 24, bottom: 24 }) as DOMRect;
    reply.append(spinner);
    expect(await readBusy()).toMatchObject(stillGenerating);
  });

  it('reads a reply with an action row and no stop button despite a lingering aria-busy', async () => {
    mountBusyReply(true);
    bridge = createGeminiHarness();
    bridge.start('turns.read', { conversationId: 'conv-busy', latest: true });
    await untilSettled(() => Boolean(bridge.outcome()));
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: { turnKey: 'r-busy:assistant', markdown: 'PONG' },
    });
  });

  it('still reports a busy reply without an action row as still being written', async () => {
    mountBusyReply(false);
    bridge = createGeminiHarness();
    bridge.start('turns.read', { conversationId: 'conv-busy', latest: true });
    await untilSettled(() => Boolean(bridge.outcome()));
    expect(bridge.outcome()).toMatchObject({
      ok: false,
      error: {
        code: 'unverified',
        details: { reason: 'still-generating', turnKey: 'r-busy:assistant' },
      },
    });
  });
});

describe('Gemini reply finished in a background tab', () => {
  beforeEach(() => {
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
  });

  // Live Chrome, CLI tab in the background: the finished reply's footer stays `animated`
  // (no `complete`) and shows no `responseActions.bars` until the tab is shown, and its
  // markdown panel keeps `aria-busy="true"`.
  function mountHiddenTabReply() {
    const page = mountGeminiPage({
      route: '/app/conv-hidden',
      turns: [{ id: 'r-hidden', userText: 'Reply with only PONG.', assistantText: 'PONG' }],
    });
    const reply = document.querySelector<HTMLElement>('#r-hidden model-response')!;
    const content = reply.querySelector<HTMLElement>('message-content')!;
    content.className = 'markdown markdown-main-panel';
    content.setAttribute('aria-busy', 'true');
    content.getBoundingClientRect = () =>
      ({ width: 300, height: 24, top: 0, left: 0, right: 300, bottom: 24 }) as DOMRect;
    const footer = document.createElement('div');
    footer.className = 'response-footer animated';
    footer.textContent = ' ';
    reply.append(footer);
    return { page, reply };
  }

  it('turns.read reads it', async () => {
    mountHiddenTabReply();
    bridge = createGeminiHarness();
    bridge.start('turns.read', { conversationId: 'conv-hidden', latest: true });
    await untilSettled(() => Boolean(bridge.outcome()));
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: { turnKey: 'r-hidden:assistant', markdown: 'PONG' },
    });
  });

  it('turns.read ignores a busy screen-reader announcer on a finished reopened reply', async () => {
    const { reply } = mountHiddenTabReply();
    reply.querySelector('message-content')!.removeAttribute('aria-busy');
    const announcer = document.createElement('div');
    announcer.className = 'model-response-label-announcer';
    announcer.setAttribute('aria-busy', 'true');
    announcer.getBoundingClientRect = () =>
      ({ width: 440, height: 1, top: 0, left: 0, right: 440, bottom: 1 }) as DOMRect;
    reply.prepend(announcer);
    bridge = createGeminiHarness();
    bridge.start('turns.read', { conversationId: 'conv-hidden', latest: true });
    await untilSettled(() => Boolean(bridge.outcome()));
    expect(bridge.outcome()).toMatchObject({ ok: true, data: { markdown: 'PONG' } });
  });

  it('turns.waitReply and turns.read agree that it is finished', async () => {
    mountHiddenTabReply();
    bridge = createGeminiHarness();
    bridge.start('turns.waitReply', {
      conversationId: 'conv-hidden',
      afterUserTurnKey: 'r-hidden:user',
      stableMs: 200,
    });
    await vi.advanceTimersByTimeAsync(2_000);
    expect(bridge.outcome()).toBeUndefined();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: { assistantTurnKey: 'r-hidden:assistant', status: 'complete' },
    });
    bridge.start('turns.read', {
      conversationId: 'conv-hidden',
      assistantTurnKey: 'r-hidden:assistant',
    });
    await untilSettled(() => Boolean(bridge.outcome()));
    expect(bridge.outcome()).toMatchObject({ ok: true, data: { markdown: 'PONG' } });
  });

  it('turns.waitReply keeps waiting while a spinner shows next to the footer', async () => {
    const { reply } = mountHiddenTabReply();
    const spinner = document.createElement('mat-progress-spinner');
    spinner.getBoundingClientRect = () =>
      ({ width: 24, height: 24, top: 0, left: 0, right: 24, bottom: 24 }) as DOMRect;
    reply.append(spinner);
    bridge = createGeminiHarness();
    bridge.start('turns.waitReply', {
      conversationId: 'conv-hidden',
      afterUserTurnKey: 'r-hidden:user',
      stableMs: 200,
    });
    await vi.advanceTimersByTimeAsync(8_000);
    expect(bridge.outcome()).toBeUndefined();
  });
});
