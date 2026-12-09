// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://notebook.google.com/" }
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { NOTEBOOKLM_BRIDGE_CONFIG } from '../notebooklm';
import { hasNotebookLmBusy } from '../notebooklm/pageReaders';
import { encodeBase64, sha256OfBytes } from '../shared/blobRelay';
import { mountNotebookWorkspace } from './notebookLmFixture';
import {
  FakeDataTransfer,
  type SiteHarness,
  createSiteHarness,
  errorCode,
  untilSettled,
} from './siteHarness';

vi.mock('@/core/utils/userEvent', () => ({ isUserEvent: vi.fn(() => false) }));
vi.mock('webextension-polyfill', () => ({
  default: { runtime: { sendMessage: vi.fn(async () => undefined) } },
}));

let bridge: SiteHarness;

function mountNotebookLmHome(options: { loggedIn?: boolean } = {}) {
  const nb1 = '11111111-2222-3333-4444-555555555555';
  const nb2 = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
  document.body.innerHTML = '';
  history.replaceState(null, '', '/');

  if (options.loggedIn === false) {
    document.body.innerHTML = `<header><a href="https://accounts.google.com/ServiceLogin">Sign in</a></header>`;
    return { nb1, nb2 };
  }

  document.body.innerHTML = `
    <welcome-page>
      <button type="button" aria-label="新建笔记本">新建笔记本</button>
      <project-grid>
        <project-button data-notebook-id="${nb1}"><span class="project-button-title">Paper Review</span></project-button>
        <project-button data-notebook-id="${nb2}"><span class="project-button-title">Architecture Spec</span></project-button>
      </project-grid>
    </welcome-page>
  `;

  document.querySelector('button[aria-label="新建笔记本"]')!.addEventListener('click', () => {
    history.pushState(null, '', `/notebook/${nb1}`);
    mountNotebookWorkspace(nb1, 'Untitled notebook');
  });

  for (const btn of document.querySelectorAll<HTMLElement>('project-button')) {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-notebook-id')!;
      const title = btn.querySelector('.project-button-title')?.textContent ?? undefined;
      history.pushState(null, '', `/notebook/${id}`);
      mountNotebookWorkspace(id, title);
    });
  }
  return { nb1, nb2 };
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

describe('NotebookLM bridge ops', () => {
  it('conversation.ready detects login-required and stays read-only on welcome-page', async () => {
    mountNotebookLmHome({ loggedIn: false });
    bridge = createSiteHarness(NOTEBOOKLM_BRIDGE_CONFIG);
    bridge.start('conversation.ready', {});
    await vi.advanceTimersByTimeAsync(100);
    expect(errorCode(bridge.outcome())).toBe('login-required');

    mountNotebookLmHome({ loggedIn: true });
    bridge = createSiteHarness(NOTEBOOKLM_BRIDGE_CONFIG);
    bridge.start('conversation.ready', {});
    await untilSettled(() => Boolean(bridge.outcome()));
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: {
        loggedIn: true,
        conversationId: null,
        evidence: { onHome: true },
      },
    });
    expect(location.pathname).toBe('/');
  });

  it('project.list, project.open, and project.create manage notebooks', async () => {
    const { nb1, nb2 } = mountNotebookLmHome();
    bridge = createSiteHarness(NOTEBOOKLM_BRIDGE_CONFIG);

    bridge.start('project.list', { site: 'notebooklm' });
    await vi.advanceTimersByTimeAsync(100);
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: {
        projects: [
          { projectId: nb1, name: 'Paper Review' },
          { projectId: nb2, name: 'Architecture Spec' },
        ],
      },
    });

    bridge.start('project.open', { site: 'notebooklm', projectId: nb2, view: 'chat' });
    await untilSettled(() => Boolean(bridge.outcome()));
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: { projectId: nb2, name: 'Architecture Spec' },
    });

    mountNotebookLmHome();
    bridge.start('project.create', { site: 'notebooklm', name: 'New Research' });
    await untilSettled(() => Boolean(bridge.outcome()));
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: { projectId: nb1 },
    });
  });

  it('tools.select, project.upload, composer.send, turns.waitReply, turns.read, and files.download work end-to-end', async () => {
    const nb1 = '11111111-2222-3333-4444-555555555555';
    mountNotebookWorkspace(nb1);

    const docBytes = new TextEncoder().encode('# Source Notes\nImportant facts.');
    const docSha = await sha256OfBytes(docBytes);

    bridge = createSiteHarness(NOTEBOOKLM_BRIDGE_CONFIG, (msg) => {
      if (msg.type === 'gv.bridge.blob.read') return { ok: true, base64: encodeBase64(docBytes) };
      if (msg.type === 'gv.bridge.media.fetch') {
        return {
          ok: true,
          file: {
            name: 'audio-overview.wav',
            size: 4096,
            sha256: 'd'.repeat(64),
            mime: 'audio/wav',
            blobId: 'srv-nb-1',
          },
        };
      }
      return undefined;
    });

    bridge.start('tools.select', { tools: ['fast-research', 'web', 'audio-overview'] });
    await untilSettled(() => Boolean(bridge.outcome()));
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: {
        requested: ['fast-research', 'web', 'audio-overview'],
        changed: true,
      },
    });

    bridge.start('project.upload', {
      site: 'notebooklm',
      projectId: nb1,
      blob: {
        blobId: 'b-doc',
        name: 'notes.md',
        size: docBytes.length,
        sha256: docSha,
        mime: 'text/markdown',
      },
    });
    await untilSettled(() => Boolean(bridge.outcome()));
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: {
        projectId: nb1,
        uploaded: { name: 'notes.md', uploadedAt: '2026-12-07T10:00:00Z' },
      },
    });

    bridge.start('composer.send', {
      text: 'Summarize key findings from notes.md',
      expect: { conversationId: nb1 },
    });
    await untilSettled(() => Boolean(bridge.outcome()));
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: { conversationId: nb1, userTurnKey: 'nb-u1' },
    });

    bridge.start('turns.waitReply', {
      conversationId: nb1,
      afterUserTurnKey: 'nb-u1',
      stableMs: 200,
    });
    await vi.advanceTimersByTimeAsync(600);
    expect(bridge.outcome()).toBeUndefined();

    const assistant = document.querySelector('#nb-a1')!;
    assistant.innerHTML = `
      <p>The sources highlight two core architectures.</p>
      <button class="citation-marker" aria-label="notes.md [1]">1</button>
    `;
    const library = document.querySelector('artifact-library')!;
    library.innerHTML = `
      <div class="artifact-card">
        <span class="artifact-title">Deep Dive Audio</span>
        <audio src="https://lh3.googleusercontent.com/nb-overview.wav"></audio>
      </div>
    `;
    await vi.advanceTimersByTimeAsync(1_200);
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: { assistantTurnKey: 'nb-a1', status: 'complete' },
    });

    bridge.start('turns.read', { conversationId: nb1, assistantTurnKey: 'nb-a1' });
    await untilSettled(() => Boolean(bridge.outcome()));
    const readOutcome = bridge.outcome();
    expect(readOutcome).toMatchObject({
      ok: true,
      data: {
        turnKey: 'nb-a1',
        files: [
          {
            kind: 'media',
            label: 'Deep Dive Audio',
            href: 'https://lh3.googleusercontent.com/nb-overview.wav',
            controlRef: 'nb:media:0',
          },
        ],
      },
    });
    if (readOutcome?.ok) {
      const md = (readOutcome.data as { markdown: string }).markdown;
      expect(md).toContain('The sources highlight two core architectures.');
      expect(md).toContain('### Citations');
      expect(md).toContain('notes.md [1]');
    }

    bridge.start('files.download', {
      conversationId: nb1,
      assistantTurnKey: 'nb-a1',
      candidate: {
        kind: 'media',
        label: 'Deep Dive Audio',
        href: 'https://lh3.googleusercontent.com/nb-overview.wav',
        controlRef: 'nb:media:0',
      },
    });
    await untilSettled(() => Boolean(bridge.outcome()));
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: { blobId: 'srv-nb-1', mime: 'audio/wav' },
    });
  });

  it('ignores zero-size progress indicators on a completed reply', async () => {
    const notebookId = '11111111-2222-3333-4444-555555555555';
    mountNotebookWorkspace(notebookId);
    document.querySelector('.messages')!.innerHTML = `
      <div data-role="user" id="nb-u1">Summarize the source.</div>
      <div data-role="assistant" id="nb-a1">A complete answer.<mat-progress-spinner></mat-progress-spinner></div>
    `;
    vi.spyOn(document.documentElement, 'getBoundingClientRect').mockReturnValue(
      new DOMRect(0, 0, 1024, 768),
    );
    expect(hasNotebookLmBusy()).toBe(false);

    bridge = createSiteHarness(NOTEBOOKLM_BRIDGE_CONFIG);
    bridge.start('turns.waitReply', {
      conversationId: notebookId,
      afterUserTurnKey: 'nb-u1',
      stableMs: 200,
    });
    await vi.advanceTimersByTimeAsync(1_000);
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: { assistantTurnKey: 'nb-a1', status: 'complete' },
    });
  });

  it('stalls when visible busy state only cycles through short loading text', async () => {
    const notebookId = '11111111-2222-3333-4444-555555555555';
    mountNotebookWorkspace(notebookId);
    document.querySelector('.messages')!.innerHTML = `
      <div data-role="user" id="nb-u1">Summarize the source.</div>
      <div data-role="assistant" id="nb-a1"><div role="progressbar">Loading</div></div>
    `;
    const spinner = document.querySelector('[role="progressbar"]')!;
    bridge = createSiteHarness(NOTEBOOKLM_BRIDGE_CONFIG);
    bridge.start('turns.waitReply', {
      conversationId: notebookId,
      afterUserTurnKey: 'nb-u1',
      stallMs: 2_000,
    });
    for (let i = 0; i < 8; i++) {
      spinner.textContent = `Loading${'.'.repeat(i % 3)}`;
      await vi.advanceTimersByTimeAsync(500);
    }
    expect(hasNotebookLmBusy()).toBe(true);
    expect(errorCode(bridge.outcome())).toBe('reply-stalled');
  });

  it('recognizes completed response actions despite a lingering busy indicator', async () => {
    const notebookId = '11111111-2222-3333-4444-555555555555';
    mountNotebookWorkspace(notebookId);
    document.querySelector('.messages')!.innerHTML = `
      <div data-role="user" id="nb-u1">Summarize the source.</div>
      <div data-role="assistant" id="nb-a1">
        <p>A complete answer.</p><button aria-label="Copy response">Copy response</button>
        <mat-progress-spinner></mat-progress-spinner>
      </div>
    `;
    bridge = createSiteHarness(NOTEBOOKLM_BRIDGE_CONFIG);
    bridge.start('turns.waitReply', {
      conversationId: notebookId,
      afterUserTurnKey: 'nb-u1',
    });
    await vi.advanceTimersByTimeAsync(100);
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: { assistantTurnKey: 'nb-a1', status: 'complete' },
    });
  });

  it('project.list waits for async hydration, strips mat-icon/button text, and returns [] on timeout', async () => {
    const nbAsync = '44444444-5555-6666-7777-888888888888';
    document.body.innerHTML = `<welcome-page><project-grid></project-grid></welcome-page>`;
    history.replaceState(null, '', '/');
    bridge = createSiteHarness(NOTEBOOKLM_BRIDGE_CONFIG);

    setTimeout(() => {
      const grid = document.querySelector('project-grid')!;
      const card = document.createElement('project-button');
      card.setAttribute('data-notebook-id', nbAsync);
      card.innerHTML = `
        <mat-icon>menu_book</mat-icon>
        <span>Clean Notebook Title</span>
        <button type="button"><mat-icon>more_vert</mat-icon>more_vert</button>
      `;
      grid.appendChild(card);
    }, 300);

    bridge.start('project.list', { site: 'notebooklm' });
    await vi.advanceTimersByTimeAsync(1_000);
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: { projects: [{ projectId: nbAsync, name: 'Clean Notebook Title' }] },
    });

    document.querySelector('project-grid')!.innerHTML = '';
    bridge.start('project.list', { site: 'notebooklm' });
    await vi.advanceTimersByTimeAsync(6_500);
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: { projects: [] },
    });
  });

  it('conversation.ready waits for initial notebook hydration spinner to clear and still resolves if busy persists at timeout', async () => {
    const nbHydrate = '55555555-6666-7777-8888-999999999999';
    mountNotebookWorkspace(nbHydrate, 'Hydrating Notebook');
    const spinner = document.createElement('mat-progress-spinner');
    document.querySelector('chat-panel')!.appendChild(spinner);

    bridge = createSiteHarness(NOTEBOOKLM_BRIDGE_CONFIG);
    bridge.start('conversation.ready', { expect: { conversationId: nbHydrate } });
    await vi.advanceTimersByTimeAsync(400);
    expect(bridge.outcome()).toBeUndefined();

    spinner.remove();
    await vi.advanceTimersByTimeAsync(400);
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: {
        loggedIn: true,
        conversationId: nbHydrate,
        evidence: { onHome: false },
      },
    });

    // If spinner persists through budget timeout while composer is mounted, still return ready
    const persistentSpinner = document.createElement('mat-progress-spinner');
    document.querySelector('chat-panel')!.appendChild(persistentSpinner);
    bridge.start(
      'conversation.ready',
      { expect: { conversationId: nbHydrate } },
      { deadline: Date.now() + 2_500 },
    );
    await vi.advanceTimersByTimeAsync(3_000);
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: { loggedIn: true, conversationId: nbHydrate },
    });
  });
});
