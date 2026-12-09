// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://notebook.google.com/" }
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { NOTEBOOKLM_BRIDGE_CONFIG } from '../notebooklm';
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

describe('Studio audio cards', () => {
  const nbAudio = '66666666-7777-8888-9999-aaaaaaaaaaaa';
  const CAPTURE_ATTR = 'data-gv-bridge-capture';
  const menuCard = (title: string) => `
    <div class="artifact-card">
      <span class="artifact-title">${title}</span>
      <button type="button" aria-label="播放">play_arrow</button>
      <button type="button" aria-label="更多" aria-haspopup="menu">more_vert</button>
    </div>`;

  function mountStudio(cards: string, extra = '') {
    mountNotebookWorkspace(nbAudio, 'Audio Overview Notebook');
    document.querySelector('artifact-library')!.innerHTML = cards;
    document.body.insertAdjacentHTML(
      'beforeend',
      `<div class="cdk-overlay-container">${extra}</div>`,
    );
    return [...document.querySelectorAll<HTMLElement>('.artifact-card')];
  }

  /** Opens a mat-menu-like panel for `card`'s menu button; Escape closes it. */
  function wireMenu(card: HTMLElement, withDownload = true) {
    const trigger = card.querySelector<HTMLElement>('button[aria-haspopup="menu"]')!;
    const state = { clicks: 0, panel: null as HTMLElement | null };
    trigger.addEventListener('click', () => {
      state.clicks += 1;
      const panel = document.createElement('div');
      panel.id = `mat-menu-panel-${Math.random().toString(36).slice(2)}`;
      panel.setAttribute('role', 'menu');
      panel.className = 'mat-mdc-menu-panel';
      panel.innerHTML = `
        ${withDownload ? '<button role="menuitem" class="mat-mdc-menu-item"><mat-icon>download</mat-icon><span>下载</span></button>' : ''}
        <button role="menuitem" class="mat-mdc-menu-item"><span>重命名</span></button>`;
      panel.addEventListener('keydown', (event) => {
        if ((event as KeyboardEvent).key !== 'Escape') return;
        panel.remove();
        trigger.removeAttribute('aria-controls');
      });
      document.querySelector('.cdk-overlay-container')!.append(panel);
      trigger.setAttribute('aria-controls', panel.id);
      state.panel = panel;
    });
    return state;
  }

  const audioDownload = (index: number, label: string) => ({
    conversationId: nbAudio,
    assistantTurnKey: 'nb-studio',
    candidate: {
      kind: 'button' as const,
      label,
      controlRef: `nb:audio:${index}`,
      href: 'https://drive.usercontent.google.com/forged-private-file',
    },
  });

  const audioFile = {
    blobId: 'blob-nb-audio',
    name: 'overview.m4a',
    size: 512,
    sha256: 'b'.repeat(64),
    mime: 'audio/mp4',
  };

  it('lists each card whose file sits behind its menu, even beside other Studio downloads', async () => {
    mountStudio(`
      <div class="artifact-card">
        <span class="artifact-title">Played Overview</span>
        <button type="button" aria-label="播放">play_arrow</button>
        <button type="button" aria-label="更多" aria-haspopup="menu">more_vert</button>
        <audio src="https://lh3.googleusercontent.com/notebooklm/played=m140"></audio>
      </div>
      ${menuCard('Menu Overview')}
      <div class="artifact-card">
        <span class="artifact-title">Briefing doc</span>
        <button type="button" aria-label="Download briefing">file_download</button>
      </div>`);
    bridge = createSiteHarness(NOTEBOOKLM_BRIDGE_CONFIG);
    bridge.start('turns.read', { conversationId: nbAudio, latest: true });
    await untilSettled(() => Boolean(bridge.outcome()));
    const outcome = bridge.outcome() as { ok: true; data: { files: { controlRef: string }[] } };
    expect(outcome.ok).toBe(true);
    expect(outcome.data.files.map((f) => f.controlRef)).toEqual([
      'nb:media:0',
      'nb:btn:0',
      'nb:audio:1',
    ]);
  });

  it("clicks only that card's own menu and marks only its Download item", async () => {
    const unrelated =
      '<div role="menu" class="mat-mdc-menu-panel"><button role="menuitem">下载</button></div>';
    const [first, second] = mountStudio(menuCard('First') + menuCard('Second'), unrelated);
    const firstMenu = wireMenu(first);
    const secondMenu = wireMenu(second);
    const seen: { message: Record<string, unknown>; marked: HTMLElement[]; mark: string[] }[] = [];
    bridge = createSiteHarness(NOTEBOOKLM_BRIDGE_CONFIG, (msg) => {
      if (msg.type !== 'gv.bridge.media.fetch') return undefined;
      const marked = [...document.querySelectorAll<HTMLElement>(`[${CAPTURE_ATTR}]`)];
      seen.push({
        message: msg,
        marked,
        mark: marked.map((el) => el.getAttribute(CAPTURE_ATTR) ?? ''),
      });
      return { ok: true, file: audioFile };
    });

    bridge.start('files.download', audioDownload(1, 'Second'));
    await untilSettled(() => Boolean(bridge.outcome()));

    expect(bridge.outcome()).toMatchObject({ ok: true, data: { blobId: 'blob-nb-audio' } });
    expect(firstMenu.clicks).toBe(0);
    expect(secondMenu.clicks).toBe(1);
    expect(seen).toHaveLength(1);
    const [{ message, marked, mark }] = seen;
    expect(message.url).toBe('');
    expect(marked).toHaveLength(1);
    expect(secondMenu.panel!.contains(marked[0])).toBe(true);
    expect(mark).toEqual([message.studioCaptureNonce]);
    expect(message.studioCaptureNonce).toMatch(/^[A-Za-z0-9_-]{32}$/);
    expect(document.querySelector(`[${CAPTURE_ATTR}]`)).toBeNull();
    expect(secondMenu.panel!.isConnected).toBe(false);
  });

  it('refuses a card whose title changed since it was read, without opening a menu', async () => {
    const [card] = mountStudio(menuCard('Renamed'));
    const menu = wireMenu(card);
    bridge = createSiteHarness(NOTEBOOKLM_BRIDGE_CONFIG);
    bridge.start('files.download', audioDownload(0, 'Original'));
    await untilSettled(() => Boolean(bridge.outcome()));
    expect(errorCode(bridge.outcome())).toBe('unsupported-data');
    expect(menu.clicks).toBe(0);
  });

  it('fails rather than use a Download item from another menu', async () => {
    const unrelated =
      '<div role="menu" class="mat-mdc-menu-panel"><button role="menuitem">下载</button></div>';
    const [card] = mountStudio(menuCard('Overview'), unrelated);
    const menu = wireMenu(card, false);
    const fetches = vi.fn();
    bridge = createSiteHarness(NOTEBOOKLM_BRIDGE_CONFIG, (msg) => {
      if (msg.type === 'gv.bridge.media.fetch') fetches(msg);
      return undefined;
    });
    bridge.start('files.download', audioDownload(0, 'Overview'));
    await untilSettled(() => Boolean(bridge.outcome()));
    expect(errorCode(bridge.outcome())).toBe('selector-missing');
    expect(fetches).not.toHaveBeenCalled();
    expect(document.querySelector(`[${CAPTURE_ATTR}]`)).toBeNull();
    expect(menu.panel!.isConnected).toBe(false);
  });

  it('removes the mark the moment the op is stopped', async () => {
    const [card] = mountStudio(menuCard('Overview'));
    wireMenu(card);
    let answer: (reply: unknown) => void = () => undefined;
    let asked = false;
    bridge = createSiteHarness(NOTEBOOKLM_BRIDGE_CONFIG, (msg) => {
      if (msg.type !== 'gv.bridge.media.fetch') return undefined;
      asked = true;
      return new Promise((resolve) => {
        answer = resolve;
      });
    });
    bridge.start('files.download', audioDownload(0, 'Overview'));
    await untilSettled(() => asked);
    expect(document.querySelectorAll(`[${CAPTURE_ATTR}]`)).toHaveLength(1);

    bridge.runtime.abort(bridge.runtime.runningTaskId!);
    expect(document.querySelector(`[${CAPTURE_ATTR}]`)).toBeNull();
    answer({
      ok: false,
      error: { code: 'cancelled', message: 'The download task ended meanwhile.' },
    });
    await untilSettled(() => Boolean(bridge.outcome()));
    expect(errorCode(bridge.outcome())).toBe('cancelled');
  });

  it('returns nothing from a notebook the person switched to while Studio loaded', async () => {
    mountStudio('');
    bridge = createSiteHarness(NOTEBOOKLM_BRIDGE_CONFIG);
    bridge.start('turns.read', { conversationId: nbAudio, latest: true });
    await vi.advanceTimersByTimeAsync(400);
    expect(bridge.outcome()).toBeUndefined();

    history.replaceState(null, '', '/notebook/bbbbbbbb-cccc-dddd-eeee-ffffffffffff');
    document.querySelector('artifact-library')!.innerHTML = menuCard('Other notebook audio');
    await untilSettled(() => Boolean(bridge.outcome()));
    expect(bridge.outcome()).toMatchObject({ ok: false, error: { code: 'cancelled' } });
  });

  it('opens no card menu without a page lease', async () => {
    const [card] = mountStudio(menuCard('Overview'));
    const menu = wireMenu(card);
    bridge = createSiteHarness(NOTEBOOKLM_BRIDGE_CONFIG);
    bridge.start('files.download', audioDownload(0, 'Overview'), { leaseId: undefined });
    await untilSettled(() => Boolean(bridge.outcome()));
    expect(errorCode(bridge.outcome())).toBe('cancelled');
    expect(menu.clicks).toBe(0);
  });

  it('lists both cards separately when artifact-library wraps artifact-library-item elements in an ungrouped container', async () => {
    mountStudio(`
      <div class="artifact-library-ungrouped-items">
        <artifact-library-item>
          <div class="artifact-item-button" data-testid="artifact-item">
            <span>First Overview</span>
            <button type="button" aria-label="播放">play_arrow</button>
            <button type="button" aria-label="更多" aria-haspopup="menu">more_vert</button>
          </div>
        </artifact-library-item>
        <artifact-library-item>
          <div class="artifact-item-button" data-testid="artifact-item">
            <span>Second Overview</span>
            <button type="button" aria-label="播放">play_arrow</button>
            <button type="button" aria-label="更多" aria-haspopup="menu">more_vert</button>
          </div>
        </artifact-library-item>
      </div>
    `);
    const items = [...document.querySelectorAll<HTMLElement>('artifact-library-item')];
    const menu1 = wireMenu(items[0]);
    const menu2 = wireMenu(items[1]);

    bridge = createSiteHarness(NOTEBOOKLM_BRIDGE_CONFIG, (msg) => {
      if (msg.type === 'gv.bridge.media.fetch' && typeof msg.studioCaptureNonce === 'string') {
        const marked = menu2.panel?.querySelector(`[${CAPTURE_ATTR}="${msg.studioCaptureNonce}"]`);
        expect(marked).not.toBeNull();
        return {
          ok: true,
          file: {
            blobId: 'blob-second',
            name: 'second.m4a',
            size: 512,
            sha256: 'c'.repeat(64),
            mime: 'audio/mp4',
          },
        };
      }
      return undefined;
    });

    bridge.start('turns.read', { conversationId: nbAudio, latest: true });
    await untilSettled(() => Boolean(bridge.outcome()));
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: {
        files: [
          { kind: 'button', label: 'First Overview', controlRef: 'nb:audio:0' },
          { kind: 'button', label: 'Second Overview', controlRef: 'nb:audio:1' },
        ],
      },
    });

    bridge.start('files.download', audioDownload(1, 'Second Overview'), { leaseId: 'lease-dual' });
    await untilSettled(() => Boolean(bridge.outcome()));
    expect(bridge.outcome()).toMatchObject({ ok: true, data: { blobId: 'blob-second' } });
    expect(menu1.clicks).toBe(0);
    expect(menu2.clicks).toBe(1);
    expect(document.querySelector('[role="menu"]')).toBeNull();
  });
});
