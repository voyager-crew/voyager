// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://www.flowmusic.app/" }
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FLOWMUSIC_BRIDGE_CONFIG } from '../flowmusic';
import { DEFAULT_FLOWMUSIC_CONVERSATION_ID, flowMusicRouteMatches } from '../flowmusic/pageReaders';
import { encodeBase64, sha256OfBytes } from '../shared/blobRelay';
import {
  FakeDataTransfer,
  type SiteHarness,
  bindFileInputFiles,
  createSiteHarness,
  errorCode,
  untilSettled,
} from './siteHarness';

vi.mock('@/core/utils/userEvent', () => ({ isUserEvent: vi.fn(() => false) }));
vi.mock('webextension-polyfill', () => ({
  default: { runtime: { sendMessage: vi.fn(async () => undefined) } },
}));

let bridge: SiteHarness;

function mountFlowMusicPage(options: { loggedIn?: boolean } = {}) {
  document.body.innerHTML = '';
  history.replaceState(null, '', '/');

  if (options.loggedIn === false) {
    document.body.innerHTML = `
      <header><button type="button">登录</button></header>
      <main><textarea aria-label="Chat message"></textarea></main>
    `;
    return;
  }

  document.body.innerHTML = `
    <header><span class="user-pill">Ultra</span></header>
    <main class="chat-stream"></main>
    <form class="chat-composer">
      <div class="attachments"></div>
      <input type="file" aria-label="Upload audio file" accept="audio/*" />
      <input type="file" aria-label="Upload image file" accept="image/*" />
      <textarea aria-label="Chat message" placeholder="Describe a song..."></textarea>
      <button type="button" aria-label="Chat settings">Lyria 2</button>
      <button type="button" aria-label="Send message">Send</button>
    </form>
  `;

  const settingsBtn = document.querySelector<HTMLButtonElement>(
    'button[aria-label="Chat settings"]',
  )!;
  let selectedModel = 'Lyria 2';
  let selectedDuration = '30s';
  let instrumental = false;
  settingsBtn.addEventListener('click', () => {
    const existing = document.querySelector('.chat-settings-popover');
    if (existing) {
      existing.remove();
      settingsBtn.setAttribute('aria-expanded', 'false');
      return;
    }
    settingsBtn.setAttribute('aria-expanded', 'true');
    const pop = document.createElement('div');
    pop.className = 'chat-settings-popover';
    pop.setAttribute('role', 'menu');
    pop.innerHTML = `
      <button type="button" role="menuitemradio" data-model-id="lyria-2" aria-checked="${selectedModel === 'Lyria 2'}">Lyria 2</button>
      <button type="button" role="menuitemradio" data-model-id="lyria-pro" aria-checked="${selectedModel === 'Lyria Pro'}">Lyria Pro</button>
      <button type="button" role="menuitemradio" aria-checked="${selectedDuration === '30s'}">30s</button>
      <button type="button" role="menuitemradio" aria-checked="${selectedDuration === '60s'}">60s</button>
      <button type="button" role="menuitemcheckbox" data-tool-id="instrumental" aria-checked="${instrumental}">Instrumental</button>
    `;
    pop.querySelector('[data-model-id="lyria-pro"]')!.addEventListener('click', (e) => {
      selectedModel = 'Lyria Pro';
      (e.currentTarget as HTMLElement).setAttribute('aria-checked', 'true');
      settingsBtn.textContent = 'Lyria Pro';
    });
    for (const durBtn of pop.querySelectorAll('button')) {
      if (durBtn.textContent === '60s') {
        durBtn.addEventListener('click', () => {
          selectedDuration = '60s';
          durBtn.setAttribute('aria-checked', 'true');
        });
      }
    }
    pop.querySelector('[data-tool-id="instrumental"]')!.addEventListener('click', (e) => {
      instrumental = !instrumental;
      (e.currentTarget as HTMLElement).setAttribute('aria-checked', String(instrumental));
    });
    document.body.appendChild(pop);
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      document.querySelector('.chat-settings-popover')?.remove();
      settingsBtn.setAttribute('aria-expanded', 'false');
    }
  });

  const attachBox = document.querySelector('.attachments')!;
  for (const input of document.querySelectorAll<HTMLInputElement>('input[type="file"]')) {
    bindFileInputFiles(input);
    input.addEventListener('change', () => {
      for (const file of Array.from(input.files ?? [])) {
        const chip = document.createElement('div');
        chip.className = 'attachment-chip';
        chip.textContent = file.name;
        attachBox.appendChild(chip);
      }
    });
  }

  const stream = document.querySelector('.chat-stream')!;
  const textarea = document.querySelector<HTMLTextAreaElement>(
    'textarea[aria-label="Chat message"]',
  )!;
  const sendBtn = document.querySelector<HTMLButtonElement>('button[aria-label="Send message"]')!;
  sendBtn.addEventListener('click', () => {
    const prompt = textarea.value;
    textarea.value = '';
    const userTurn = document.createElement('div');
    userTurn.setAttribute('data-role', 'user');
    userTurn.id = 'fm-u1';
    userTurn.textContent = prompt;
    const assistantTurn = document.createElement('div');
    assistantTurn.setAttribute('data-role', 'assistant');
    assistantTurn.id = 'fm-a1';
    assistantTurn.innerHTML = `<div role="progressbar">Composing...</div>`;
    stream.append(userTurn, assistantTurn);
  });
}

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

describe('Flow Music bridge ops', () => {
  it('conversation.ready rejects logged-out page with login-required and passes when signed in', async () => {
    mountFlowMusicPage({ loggedIn: false });
    bridge = createSiteHarness(FLOWMUSIC_BRIDGE_CONFIG);
    bridge.start('conversation.ready', {});
    await vi.advanceTimersByTimeAsync(100);
    expect(errorCode(bridge.outcome())).toBe('login-required');

    mountFlowMusicPage({ loggedIn: true });
    bridge = createSiteHarness(FLOWMUSIC_BRIDGE_CONFIG);
    bridge.start('conversation.ready', {});
    await vi.advanceTimersByTimeAsync(100);
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: { loggedIn: true, mode: 'chat', conversationId: null },
    });
  });

  it('model.inspect, model.select, and tools.select drive Chat settings', async () => {
    mountFlowMusicPage();
    bridge = createSiteHarness(FLOWMUSIC_BRIDGE_CONFIG);

    bridge.start('model.inspect', {});
    await vi.advanceTimersByTimeAsync(100);
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: { triggerText: 'Lyria 2', triggerExpanded: false },
    });

    bridge.start('model.select', {
      target: { mode: 'chat', model: 'Lyria Pro' },
      capturePrevious: true,
    });
    await untilSettled(() => Boolean(bridge.outcome()));
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: {
        changed: true,
        previous: { modelLabel: 'Lyria 2' },
        observed: { modelId: 'lyria-pro', modelLabel: 'Lyria Pro' },
      },
    });

    bridge.start('model.select', {
      target: { mode: 'chat', model: 'current' },
      options: { duration: '60s' },
    });
    await untilSettled(() => Boolean(bridge.outcome()));
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: {
        changed: true,
        observed: { modelLabel: 'Lyria Pro' },
      },
    });

    bridge.start('tools.select', { tools: ['instrumental'] });
    await untilSettled(() => Boolean(bridge.outcome()));
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: { requested: ['instrumental'], active: ['instrumental'], changed: true },
    });
  });

  it('composer.attach routes audio & image to specialized inputs, sends prompt, reads audio & downloads stem', async () => {
    mountFlowMusicPage();
    const audioBytes = new TextEncoder().encode('mp3-sample-data');
    const coverBytes = new TextEncoder().encode('png-cover-data');
    const audioSha = await sha256OfBytes(audioBytes);
    const coverSha = await sha256OfBytes(coverBytes);

    bridge = createSiteHarness(FLOWMUSIC_BRIDGE_CONFIG, (msg) => {
      if (msg.type === 'gv.bridge.blob.read') {
        return {
          ok: true,
          base64: encodeBase64(msg.blobId === 'b-aud' ? audioBytes : coverBytes),
        };
      }
      if (msg.type === 'gv.bridge.media.fetch') {
        return {
          ok: true,
          file: {
            name: 'synthwave-mix.mp3',
            size: 2048,
            sha256: 'c'.repeat(64),
            mime: 'audio/mpeg',
            blobId: 'srv-fm-1',
          },
        };
      }
      return undefined;
    });

    bridge.start('composer.attach', {
      blobs: [
        {
          blobId: 'b-aud',
          name: 'hook.mp3',
          size: audioBytes.length,
          sha256: audioSha,
          mime: 'audio/mpeg',
        },
        {
          blobId: 'b-img',
          name: 'cover.png',
          size: coverBytes.length,
          sha256: coverSha,
          mime: 'image/png',
        },
      ],
    });
    await untilSettled(() => Boolean(bridge.outcome()));
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: {
        attached: [
          { name: 'hook.mp3', method: 'input' },
          { name: 'cover.png', method: 'input' },
        ],
      },
    });
    const audioInput = document.querySelector<HTMLInputElement>(
      'input[aria-label="Upload audio file"]',
    )!;
    const imageInput = document.querySelector<HTMLInputElement>(
      'input[aria-label="Upload image file"]',
    )!;
    expect(audioInput.files?.[0]?.name).toBe('hook.mp3');
    expect(imageInput.files?.[0]?.name).toBe('cover.png');

    bridge.start('composer.send', {
      text: 'Upbeat synthwave track 120 BPM',
      expectAttachments: ['hook.mp3', 'cover.png'],
    });
    await untilSettled(() => Boolean(bridge.outcome()));
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: { conversationId: 'flowmusic-session', userTurnKey: 'fm-u1' },
    });

    bridge.start('turns.waitReply', {
      conversationId: 'flowmusic-session',
      afterUserTurnKey: 'fm-u1',
      stableMs: 200,
    });
    await vi.advanceTimersByTimeAsync(600);
    expect(bridge.outcome()).toBeUndefined();

    const assistantTurn = document.querySelector('#fm-a1')!;
    assistantTurn.innerHTML = `
      <div class="track-card">
        <h3>Neon Pulse</h3>
        <p>Lyrics: Chasing midnight lights.</p>
        <audio src="https://cdn.scf.usercontent.goog/tracks/neon-pulse.mp3" aria-label="Neon Pulse"></audio>
        <a href="https://cdn.scf.usercontent.goog/tracks/neon-pulse-drums.wav" download="drums.wav">Download Drums Stem</a>
      </div>
    `;
    await vi.advanceTimersByTimeAsync(1_200);
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: { assistantTurnKey: 'fm-a1', status: 'complete' },
    });

    bridge.start('turns.read', { conversationId: 'flowmusic-session', assistantTurnKey: 'fm-a1' });
    await untilSettled(() => Boolean(bridge.outcome()));
    const readOutcome = bridge.outcome();
    expect(readOutcome).toMatchObject({
      ok: true,
      data: {
        turnKey: 'fm-a1',
        files: [
          {
            kind: 'media',
            label: 'Neon Pulse',
            href: 'https://cdn.scf.usercontent.goog/tracks/neon-pulse.mp3',
            controlRef: 'fm:audio:0',
          },
          {
            kind: 'media',
            label: 'Download Drums Stem',
            href: 'https://cdn.scf.usercontent.goog/tracks/neon-pulse-drums.wav',
            controlRef: 'fm:btn:0',
          },
        ],
      },
    });
    if (readOutcome?.ok) {
      expect((readOutcome.data as { markdown: string }).markdown).toContain(
        'Chasing midnight lights.',
      );
    }

    bridge.start('files.download', {
      conversationId: 'flowmusic-session',
      assistantTurnKey: 'fm-a1',
      candidate: {
        kind: 'media',
        label: 'Neon Pulse',
        href: 'https://cdn.scf.usercontent.goog/tracks/neon-pulse.mp3',
        controlRef: 'fm:audio:0',
      },
    });
    await untilSettled(() => Boolean(bridge.outcome()));
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: { blobId: 'srv-fm-1', mime: 'audio/mpeg' },
    });
  });

  it('composer.send allows "/" -> "/session/<id>" route transition cleanly', async () => {
    mountFlowMusicPage();
    const textarea = document.querySelector<HTMLTextAreaElement>(
      'textarea[aria-label="Chat message"]',
    )!;
    const oldSend = document.querySelector<HTMLButtonElement>('button[aria-label="Send message"]')!;
    const sendBtn = oldSend.cloneNode(true) as HTMLButtonElement;
    oldSend.replaceWith(sendBtn);
    const stream = document.querySelector('.chat-stream')!;
    sendBtn.addEventListener('click', () => {
      const prompt = textarea.value;
      setTimeout(() => {
        textarea.value = '';
        history.pushState(null, '', '/session/sess-999');
        const userTurn = document.createElement('div');
        userTurn.setAttribute('data-role', 'user');
        userTurn.id = 'fm-u-sess';
        userTurn.textContent = prompt;
        stream.appendChild(userTurn);
      }, 30);
    });

    expect(FLOWMUSIC_BRIDGE_CONFIG.sameRoute!(new Set(['/']), '/session/sess-999')).toBe(true);
    expect(
      FLOWMUSIC_BRIDGE_CONFIG.sameRoute!(new Set(['/', '/session']), '/session/sess-999'),
    ).toBe(true);
    expect(
      FLOWMUSIC_BRIDGE_CONFIG.sameRoute!(new Set(['/session/sess-1']), '/session/sess-999'),
    ).toBe(false);

    bridge = createSiteHarness(FLOWMUSIC_BRIDGE_CONFIG);
    bridge.start('composer.send', { text: 'Ambient lo-fi beat' });
    await untilSettled(() => Boolean(bridge.outcome()));
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: {
        conversationId: 'sess-999',
        userTurnKey: 'fm-u-sess',
      },
    });
    expect(location.pathname).toBe('/session/sess-999');
  });

  it('composer.send waits for delayed /session/<id> pushState and DEFAULT_FLOWMUSIC_CONVERSATION_ID matches /session/<id>', async () => {
    expect(flowMusicRouteMatches(DEFAULT_FLOWMUSIC_CONVERSATION_ID, '/')).toBe(true);
    expect(flowMusicRouteMatches(DEFAULT_FLOWMUSIC_CONVERSATION_ID, '/session/delayed-99')).toBe(
      true,
    );
    expect(flowMusicRouteMatches('other-id', '/session/delayed-99')).toBe(false);

    mountFlowMusicPage();
    const textarea = document.querySelector<HTMLTextAreaElement>(
      'textarea[aria-label="Chat message"]',
    )!;
    const oldSend = document.querySelector<HTMLButtonElement>('button[aria-label="Send message"]')!;
    const sendBtn = oldSend.cloneNode(true) as HTMLButtonElement;
    oldSend.replaceWith(sendBtn);
    const stream = document.querySelector('.chat-stream')!;
    sendBtn.addEventListener('click', () => {
      const prompt = textarea.value;
      textarea.value = '';
      const userTurn = document.createElement('div');
      userTurn.setAttribute('data-role', 'user');
      userTurn.id = 'fm-u-delayed';
      userTurn.textContent = prompt;
      const assistantTurn = document.createElement('div');
      assistantTurn.setAttribute('data-role', 'assistant');
      assistantTurn.id = 'fm-a-delayed';
      assistantTurn.innerHTML = `<div role="progressbar">Composing...</div>`;
      stream.append(userTurn, assistantTurn);
      // URL navigates after started=true
      setTimeout(() => {
        history.pushState(null, '', '/session/delayed-99');
      }, 600);
    });

    bridge = createSiteHarness(FLOWMUSIC_BRIDGE_CONFIG);
    bridge.start('composer.send', { text: 'Delayed route session' });
    await untilSettled(() => Boolean(bridge.outcome()));
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: {
        conversationId: 'delayed-99',
        userTurnKey: 'fm-u-delayed',
      },
    });

    // turns.waitReply and turns.read with DEFAULT_FLOWMUSIC_CONVERSATION_ID still match on /session/delayed-99
    bridge.start('turns.waitReply', {
      conversationId: DEFAULT_FLOWMUSIC_CONVERSATION_ID,
      afterUserTurnKey: 'fm-u-delayed',
      stableMs: 200,
    });
    await vi.advanceTimersByTimeAsync(400);
    document.querySelector('#fm-a-delayed')!.innerHTML = `<p>Track ready on delayed session.</p>`;
    await vi.advanceTimersByTimeAsync(1_000);
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: { assistantTurnKey: 'fm-a-delayed', status: 'complete' },
    });

    bridge.start('turns.read', {
      conversationId: DEFAULT_FLOWMUSIC_CONVERSATION_ID,
      assistantTurnKey: 'fm-a-delayed',
    });
    await untilSettled(() => Boolean(bridge.outcome()));
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: { turnKey: 'fm-a-delayed' },
    });
  });

  it('turns.waitReply started on "/" does not abort with route-changed when URL updates to /session/<uuid>', async () => {
    mountFlowMusicPage();
    const stream = document.querySelector('.chat-stream')!;
    stream.innerHTML = `
      <div data-role="user" id="fm-u-root">Generate chillwave</div>
      <div data-role="assistant" id="fm-a-root"><div role="progressbar">Composing...</div></div>
    `;

    bridge = createSiteHarness(FLOWMUSIC_BRIDGE_CONFIG);
    bridge.start('turns.waitReply', {
      conversationId: DEFAULT_FLOWMUSIC_CONVERSATION_ID,
      afterUserTurnKey: 'fm-u-root',
      stableMs: 200,
    });

    await vi.advanceTimersByTimeAsync(400);
    history.pushState(null, '', '/session/11111111-2222-3333-4444-555555555555');
    await vi.advanceTimersByTimeAsync(500);
    expect(bridge.outcome()).toBeUndefined();

    document.querySelector('#fm-a-root')!.innerHTML = `<p>Chillwave ready.</p>`;
    await vi.advanceTimersByTimeAsync(1_000);
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: { assistantTurnKey: 'fm-a-root', status: 'complete' },
    });
  });
});
