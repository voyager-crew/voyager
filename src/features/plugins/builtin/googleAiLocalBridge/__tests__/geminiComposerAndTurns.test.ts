// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://gemini.google.com/app" }
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { findGeminiComposerField } from '@/core/gemini/composer/controls';
import * as userEvent from '@/core/utils/userEvent';
import { installGeminiSelectorPatch } from '@/pages/content/__tests__/geminiOnlineSelectorFixture';

import { encodeBase64, sha256OfBytes } from '../shared/blobRelay';
import { type GeminiHarness, createGeminiHarness, errorCode } from './geminiHarness';
import { mountGeminiPage, stampGeminiTurn } from './geminiPageFixture';
import { untilSettled } from './siteHarness';

vi.mock('@/core/utils/userEvent', () => ({ isUserEvent: vi.fn(() => false) }));

class FakeDataTransfer {
  private readonly list: File[] = [];
  readonly items = { add: (file: File) => this.list.push(file) };
  get files(): File[] {
    return [...this.list];
  }
}

let bridge: GeminiHarness;

beforeEach(() => {
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
  });
  vi.stubGlobal('DataTransfer', FakeDataTransfer);
  Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
});

afterEach(() => {
  const running = bridge?.runtime.runningTaskId;
  if (running) bridge.runtime.abort(running);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('Gemini bridge ops: composer, turns, and files.download', () => {
  it('composer.attach pulls chunks, verifies sha256, attaches via input, and settles', async () => {
    mountGeminiPage({ includeFileInput: true });
    const bytes = new TextEncoder().encode('hello gemini attachment');
    const sha256 = await sha256OfBytes(bytes);

    bridge = createGeminiHarness((msg) => {
      if (msg.type === 'gv.bridge.blob.read') {
        return { ok: true, base64: encodeBase64(bytes) };
      }
      return undefined;
    });

    bridge.start('composer.attach', {
      blobs: [
        {
          blobId: 'blob-1',
          name: 'note.txt',
          size: bytes.length,
          sha256,
          mime: 'text/plain',
        },
      ],
    });
    await untilSettled(() => Boolean(bridge.outcome()));
    expect(bridge.outcome()).toEqual({
      ok: true,
      data: { attached: [{ name: 'note.txt', method: 'input' }], evidence: expect.any(Object) },
    });
  });

  it('composer.attach falls back to paste when no file input is mounted', async () => {
    mountGeminiPage({ includeFileInput: false });
    const bytes = new TextEncoder().encode('pasted content');
    const sha256 = await sha256OfBytes(bytes);

    bridge = createGeminiHarness((msg) =>
      msg.type === 'gv.bridge.blob.read' ? { ok: true, base64: encodeBase64(bytes) } : undefined,
    );

    bridge.start('composer.attach', {
      blobs: [
        {
          blobId: 'blob-2',
          name: 'pasted.txt',
          size: bytes.length,
          sha256,
          mime: 'text/plain',
        },
      ],
    });
    await untilSettled(() => Boolean(bridge.outcome()));
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: { attached: [{ name: 'pasted.txt', method: 'paste' }] },
    });
  });

  it('composer.send inserts prompt, clicks send, confirms route + turn, and refuses busy drafts', async () => {
    const page = mountGeminiPage({ route: '/app' });
    bridge = createGeminiHarness();

    bridge.start('composer.send', { text: 'Summarize Gemini architecture' });
    await untilSettled(() => Boolean(bridge.outcome()));
    expect(bridge.outcome()).toEqual({
      ok: true,
      data: {
        conversationId: 'conv-gem-123',
        url: expect.any(String),
        userTurnKey: 'turn-new:user',
      },
    });

    // Draft in composer triggers composer-busy without touching page
    page.editor.textContent = 'user typing';
    const beforeClicks = page.events().clicks;
    bridge.start('composer.send', { text: 'Overwrite?' });
    await vi.advanceTimersByTimeAsync(200);
    expect(errorCode(bridge.outcome())).toBe('composer-busy');
    expect(page.events().clicks).toBe(beforeClicks);
  });

  it('turns.waitReply auto-confirms Deep Research when requested and waits for settled reply', async () => {
    const page = mountGeminiPage({
      route: '/app/conv-dr-1',
      turns: [
        {
          id: 'r1',
          userText: 'Research quantum error correction',
          assistantText: 'Here is my research plan.',
          researchConfirmButton: true,
          loading: true,
        },
      ],
    });
    page.setStopMode(true);
    bridge = createGeminiHarness();

    bridge.start('turns.waitReply', {
      conversationId: 'conv-dr-1',
      afterUserTurnKey: 'r1:user',
      autoConfirmResearch: true,
      stableMs: 200,
    });
    await vi.advanceTimersByTimeAsync(600);
    // Research button should have been clicked and removed
    expect(page.historyEl.textContent).not.toContain('开始研究');
    expect(bridge.outcome()).toBeUndefined();

    // Now finish generation
    page.setStopMode(false);
    page.historyEl.querySelector('chat-loading-animation')?.remove();
    const msgContent = page.historyEl.querySelector('message-content');
    msgContent!.innerHTML = '<p>Complete Deep Research Report</p>';
    const ma = document.createElement('message-actions');
    page.historyEl.querySelector('model-response')!.appendChild(ma);

    await vi.advanceTimersByTimeAsync(1_500);
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: {
        assistantTurnKey: 'r1:assistant',
        status: 'complete',
        evidence: { researchConfirmed: true },
      },
    });
  });

  it('turns.read extracts markdown, thoughts, and media/button file candidates', async () => {
    mountGeminiPage({
      route: '/app/conv-read-1',
      turns: [
        {
          id: 'r1',
          userText: 'Generate an image and explain',
          thoughts: 'Thinking Process: step 1, analyze prompt.',
          assistantText: 'Here is the explanation.',
          imageSrc: 'https://lh3.googleusercontent.com/generated-sample',
          audioSrc: 'https://lh3.googleusercontent.com/track-sample.mp3',
          actions: true,
        },
      ],
    });
    bridge = createGeminiHarness();

    bridge.start('turns.read', { conversationId: 'conv-read-1', latest: true });
    await untilSettled(() => Boolean(bridge.outcome()));
    const outcome = bridge.outcome();
    expect(outcome).toMatchObject({
      ok: true,
      data: {
        turnKey: 'r1:assistant',
        thoughts: 'step 1, analyze prompt.',
      },
    });
    if (outcome?.ok) {
      const data = outcome.data as {
        markdown: string;
        files: { kind: string; href?: string; controlRef: string }[];
      };
      expect(data.markdown).toContain('Here is the explanation.');
      expect(data.files).toHaveLength(2);
      expect(data.files[0]).toMatchObject({
        kind: 'media',
        href: 'https://lh3.googleusercontent.com/generated-sample',
        controlRef: 'media:img:0',
      });
      expect(data.files[1]).toMatchObject({
        kind: 'media',
        href: 'https://lh3.googleusercontent.com/track-sample.mp3',
        controlRef: 'media:av:0',
      });
    }
  });

  it('files.download fetches candidate bytes via runtime image relay and uploads chunked blob', async () => {
    mountGeminiPage({
      route: '/app/conv-dl-1',
      turns: [
        {
          id: 'r1',
          userText: 'Make image',
          assistantText: 'Done',
          imageSrc: 'https://lh3.googleusercontent.com/art.png',
          actions: true,
        },
      ],
    });

    const imageBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
    const sha256 = await sha256OfBytes(imageBytes);
    const runtimeMod = await import('@/core/utils/runtimeImageFetch');
    const fetchSpy = vi.spyOn(runtimeMod, 'fetchImageViaExtensionRuntime').mockResolvedValueOnce({
      base64: Buffer.from(imageBytes).toString('base64'),
      contentType: 'image/png',
    });

    const writtenChunks: string[] = [];
    bridge = createGeminiHarness((msg) => {
      if (msg.type === 'gv.bridge.blob.create') return { ok: true, blobId: 'srv-blob-9' };
      if (msg.type === 'gv.bridge.blob.write') {
        writtenChunks.push(msg.base64 as string);
        return { ok: true };
      }
      if (msg.type === 'gv.bridge.blob.commit') {
        return { ok: true, blobId: 'srv-blob-9', size: imageBytes.length, sha256 };
      }
      return undefined;
    });

    bridge.start('files.download', {
      conversationId: 'conv-dl-1',
      assistantTurnKey: 'r1:assistant',
      candidate: {
        kind: 'media',
        label: 'Generated art',
        href: 'https://lh3.googleusercontent.com/art.png',
        controlRef: 'media:img:0',
      },
    });
    await untilSettled(() => Boolean(bridge.outcome()));
    expect(fetchSpy).toHaveBeenCalledWith('https://lh3.googleusercontent.com/art.png');
    fetchSpy.mockRestore();
    expect(writtenChunks.length).toBe(1);
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: {
        blobId: 'srv-blob-9',
        size: imageBytes.length,
        sha256,
        mime: 'image/png',
      },
    });
  });

  it('does not confirm a send from an unrelated remote sent-chip text match', async () => {
    const page = mountGeminiPage({ route: '/app' });
    const retire = await installGeminiSelectorPatch({ 'sentChips.lines': ['.foreign-chip'] });
    try {
      page.setSendHandler(() => {
        page.editor.textContent = '';
        page.editor.classList.add('ql-blank');
        page.sendBtn.disabled = true;
        history.pushState({}, '', '/app/conv-foreign');
        const container = document.createElement('div');
        container.className = 'conversation-container';
        container.id = 'turn-foreign';
        const uq = document.createElement('user-query');
        uq.innerHTML =
          '<p class="query-text-line">Actual unrelated prompt</p><span class="foreign-chip">Requested prompt</span>';
        container.appendChild(uq);
        page.historyEl.appendChild(container);
      });
      bridge = createGeminiHarness();
      bridge.start('composer.send', { text: 'Requested prompt' });
      await vi.advanceTimersByTimeAsync(2_000);
      expect(bridge.outcome()).toBeUndefined();
      await vi.advanceTimersByTimeAsync(65_000);
      expect(bridge.outcome()).toMatchObject({ ok: false });
    } finally {
      retire();
    }
  });

  it('composer.send matches live user-query with visually-hidden "你说 " prefix and .query-text', async () => {
    const page = mountGeminiPage({ route: '/app' });
    page.setSendHandler(() => {
      const promptText = (page.editor.textContent ?? '').trim();
      page.editor.textContent = '';
      page.editor.classList.add('ql-blank');
      page.sendBtn.disabled = true;
      setTimeout(() => {
        history.pushState({}, '', '/app/conv-prefix-1');
        const container = document.createElement('div');
        container.className = 'conversation-container';
        container.id = 'turn-prefix';
        const uq = document.createElement('user-query');
        uq.innerHTML = `<span class="cdk-visually-hidden">你说 </span><div class="query-text"><p class="query-text-line">${promptText}</p></div>`;
        container.appendChild(uq);
        page.historyEl.appendChild(container);
        stampGeminiTurn(container, 'conv-prefix-1');
      }, 20);
    });
    bridge = createGeminiHarness();
    bridge.start('composer.send', { text: '只用一句话回答：1+1等于几？' });
    await untilSettled(() => Boolean(bridge.outcome()));
    expect(bridge.outcome()).toEqual({
      ok: true,
      data: {
        conversationId: 'conv-prefix-1',
        url: expect.any(String),
        userTurnKey: 'turn-prefix:user',
      },
    });

    // Also handles fallback when .query-text is absent and "你说 " is prepended directly
    page.setSendHandler(() => {
      const promptText = (page.editor.textContent ?? '').trim();
      page.editor.textContent = '';
      page.editor.classList.add('ql-blank');
      page.sendBtn.disabled = true;
      setTimeout(() => {
        page.appendTurn({ id: 'turn-prefix-2', userText: `你说 ${promptText}` });
      }, 20);
    });
    bridge.start('composer.send', {
      text: 'Second prompt',
      expect: { conversationId: 'conv-prefix-1' },
    });
    await untilSettled(() => Boolean(bridge.outcome()));
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: { conversationId: 'conv-prefix-1', userTurnKey: 'turn-prefix-2:user' },
    });
  });

  it('turns.read waits for asynchronous Angular turn hydration on existing conversation URLs', async () => {
    const page = mountGeminiPage({ route: '/app/conv-async-read' });
    bridge = createGeminiHarness();

    bridge.start('turns.read', { conversationId: 'conv-async-read', latest: true });
    await vi.advanceTimersByTimeAsync(500);
    expect(bridge.outcome()).toBeUndefined();

    setTimeout(() => {
      page.appendTurn({
        id: 'r-async',
        userText: 'Explain hydration',
        assistantText: 'Hydrated reply content.',
        actions: true,
      });
    }, 800);

    await untilSettled(() => Boolean(bridge.outcome()));
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: {
        turnKey: 'r-async:assistant',
        markdown: 'Hydrated reply content.',
      },
    });
  });

  it('turns.read ignores idle chat-loading-animation and composer.send nudges throttled Quill + falls back to document send button', async () => {
    const page = mountGeminiPage({
      route: '/app/conv-idle-loader',
      turns: [
        {
          id: 'r-idle',
          userText: 'Say hello',
          assistantText: 'Hello there!',
          loading: true,
          actions: true,
        },
      ],
    });
    bridge = createGeminiHarness();

    // Idle chat-loading-animation without visible stop button must not block turns.read
    bridge.start('turns.read', { conversationId: 'conv-idle-loader', latest: true });
    await untilSettled(() => Boolean(bridge.outcome()));
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: {
        turnKey: 'r-idle:assistant',
        markdown: 'Hello there!',
      },
    });

    // Move send button outside composer root and add Voyager fake send button
    page.sendBtn.parentElement?.remove();
    const voyagerWrap = document.createElement('div');
    voyagerWrap.id = 'gv-pm-panel';
    const fakeBtn = document.createElement('button');
    fakeBtn.setAttribute('aria-label', '发送');
    voyagerWrap.appendChild(fakeBtn);
    document.body.appendChild(voyagerWrap);

    const externalSend = document.createElement('button');
    externalSend.setAttribute('aria-label', '发送');
    externalSend.disabled = true;
    externalSend.addEventListener('click', () => {
      const promptText = (page.editor.textContent ?? '').trim();
      page.editor.textContent = '';
      setTimeout(() => {
        page.appendTurn({ id: 'turn-nudged', userText: promptText });
      }, 20);
    });
    document.body.appendChild(externalSend);

    let inputEvents = 0;
    page.editor.addEventListener('input', (e) => {
      if (e instanceof InputEvent && e.inputType === 'insertText' && e.data === '') {
        inputEvents += 1;
        setTimeout(() => {
          externalSend.disabled = false;
        }, 5_200);
      }
    });

    bridge.start('composer.send', {
      text: 'Test Quill nudge',
      expect: { conversationId: 'conv-idle-loader' },
    });
    await vi.advanceTimersByTimeAsync(7_000);
    expect(inputEvents).toBe(1);
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: {
        conversationId: 'conv-idle-loader',
        userTurnKey: 'turn-nudged:user',
      },
    });
  });

  it('composer.send upgrades synthetic gemini-user-0 key to real exchange owner key when hydrated', async () => {
    const page = mountGeminiPage({ route: '/app' });
    page.setSendHandler(() => {
      const promptText = (page.editor.textContent ?? '').trim();
      page.editor.textContent = '';
      page.editor.classList.add('ql-blank');
      page.sendBtn.disabled = true;
      // Frame 1: user-query appears without exchange owner id -> synthetic gemini-user-0
      const container = document.createElement('div');
      container.className = 'conversation-container';
      const uq = document.createElement('user-query');
      uq.innerHTML = `<div class="query-text"><p class="query-text-line">${promptText}</p></div>`;
      container.appendChild(uq);
      page.historyEl.appendChild(container);
      // 500ms later: Angular assigns exchange owner id + /app/<conversationId>
      setTimeout(() => {
        container.id = 'deadbeef01';
        history.pushState({}, '', '/app/conv-upgraded-1');
        stampGeminiTurn(container, 'conv-upgraded-1');
      }, 500);
    });

    bridge = createGeminiHarness();
    bridge.start('composer.send', { text: 'Test synthetic key upgrade' });
    await vi.advanceTimersByTimeAsync(1_200);
    expect(bridge.outcome()).toEqual({
      ok: true,
      data: {
        conversationId: 'conv-upgraded-1',
        url: expect.stringContaining('/app/conv-upgraded-1'),
        userTurnKey: 'deadbeef01:user',
      },
    });
  });

  it('composer.send ignores trusted beforeinput fired synchronously by document.execCommand (Firefox)', async () => {
    const page = mountGeminiPage({ route: '/app' });
    const origExecCommand = document.execCommand;
    const isUserEventSpy = vi.spyOn(userEvent, 'isUserEvent');
    document.execCommand = vi.fn((command: string, _showUi?: boolean, value?: string) => {
      if (command === 'insertText' && typeof value === 'string') {
        isUserEventSpy.mockReturnValueOnce(true);
        page.editor.dispatchEvent(
          new InputEvent('beforeinput', {
            bubbles: true,
            inputType: 'insertText',
            data: value,
          }),
        );
        page.editor.textContent = value;
        page.editor.classList.remove('ql-blank');
        page.sendBtn.disabled = false;
        page.editor.dispatchEvent(
          new InputEvent('input', { bubbles: true, inputType: 'insertText', data: value }),
        );
        return true;
      }
      return false;
    }) as typeof document.execCommand;

    try {
      bridge = createGeminiHarness();
      bridge.start('composer.send', { text: 'Firefox execCommand prompt' });
      await untilSettled(() => Boolean(bridge.outcome()));
      expect(bridge.outcome()).toEqual({
        ok: true,
        data: expect.objectContaining({ conversationId: expect.any(String) }),
      });
    } finally {
      isUserEventSpy.mockRestore();
      document.execCommand = origExecCommand;
    }
  });

  it('composer.send ignores Gemini SSR .initial-input-area-container textarea skeleton', async () => {
    const page = mountGeminiPage({ route: '/app' });
    // Gemini's SSR skeleton renders first; the live composer hydrates after it.
    page.inputArea.remove();
    const skeleton = document.createElement('div');
    skeleton.className = 'initial-input-area-container';
    skeleton.innerHTML =
      '<div class="initial-input-area"><div class="text-input-field"><textarea class="gds-body-l"></textarea></div></div>';
    document.body.prepend(skeleton);
    expect(findGeminiComposerField()).toBeNull();
    setTimeout(() => skeleton.after(page.inputArea), 300);

    bridge = createGeminiHarness();
    bridge.start('composer.send', { text: 'Live composer prompt' });
    await untilSettled(() => Boolean(bridge.outcome()));
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: { conversationId: expect.any(String) },
    });
    expect(skeleton.querySelector('textarea')?.value).toBe('');
    expect(page.editor.textContent).toBe('');
  });
});
