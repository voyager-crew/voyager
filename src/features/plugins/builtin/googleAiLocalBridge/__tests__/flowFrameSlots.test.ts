// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://flow.google.com/" }
/**
 * Flow's frames mode (December 2026): composer.attach puts the first file in
 * the Start slot and the second in End, each through the slot's picker and its
 * "Upload media" file input, then "Add to prompt"; Flow's image-rights notice stops the op for the
 * person instead of being answered.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FLOW_BRIDGE_CONFIG } from '../flow';
import { readFlowGeneratedMedia } from '../flow/pageReaders';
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
const bytes = new TextEncoder().encode('png-frame-bytes');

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

/** A frames-mode composer; `consent` shows the rights notice on the first upload. */
function mountFrames(consent: boolean) {
  history.replaceState(null, '', '/project/55555555-6666-7777-8888-999999999999');
  document.body.innerHTML = `
    <flow-base-prompt-box>
      <flow-ingredient-bar>
        <div class="frame-trigger"><button type="button" class="empty-chip">Start</button></div>
        <button type="button" aria-label="Swap first and last frames">swap_horiz</button>
        <div class="frame-trigger"><button type="button" class="empty-chip">End</button></div>
      </flow-ingredient-bar>
      <div class="prompt-box-body"><flow-rich-text-editor><div class="prosemirror-editor">
        <div role="textbox" contenteditable="true" aria-label="What do you want to create?"></div>
      </div></flow-rich-text-editor></div>
    </flow-base-prompt-box>
    <div class="cdk-overlay-container"></div>`;
  const filled: Record<string, string> = {};
  const uploaded: string[] = [];
  const overlay = document.querySelector('.cdk-overlay-container')!;
  for (const slot of document.querySelectorAll<HTMLElement>('.frame-trigger')) {
    const label = slot.textContent!.trim();
    slot.querySelector('button')!.addEventListener('click', () => {
      overlay.innerHTML = `<div class="cdk-overlay-pane"><h2>Select a frame image</h2><button type="button">upload Upload media</button></div>`;
      overlay.querySelector('button')!.addEventListener('click', () => {
        const input = document.createElement('input');
        input.type = 'file';
        input.multiple = true;
        bindFileInputFiles(input);
        input.addEventListener('change', () => {
          if (consent) {
            overlay.insertAdjacentHTML(
              'beforeend',
              `<div class="cdk-overlay-pane"><mat-dialog-container role="dialog"><flow-upload-consent-dialog><h2>Rights to use this image</h2><button>Cancel</button><button>I agree</button></flow-upload-consent-dialog></mat-dialog-container></div>`,
            );
            return;
          }
          const name = input.files?.[0]?.name ?? '';
          const pane = overlay.querySelector('.cdk-overlay-pane')!;
          // Flow lists the upload; it starts selected only when nothing else is listed.
          const first = uploaded.length === 0;
          uploaded.unshift(name);
          const rows = uploaded.map((n) => {
            const active = first && n === name ? ' asset-item-active' : '';
            return `<button type="button" role="option" class="asset-item${active}"><span class="asset-title">${n}</span></button>`;
          });
          pane.insertAdjacentHTML(
            'beforeend',
            `${rows.join('')}<button type="button" class="detail-add-to-prompt-btn">Add to prompt</button>`,
          );
          for (const item of pane.querySelectorAll<HTMLElement>('.asset-item')) {
            item.addEventListener('click', () => {
              for (const other of pane.querySelectorAll('.asset-item')) {
                other.classList.remove('asset-item-active');
              }
              item.classList.add('asset-item-active');
            });
          }
          pane.querySelector('.detail-add-to-prompt-btn')!.addEventListener('click', () => {
            filled[label] =
              pane.querySelector('.asset-item-active .asset-title')?.textContent ?? '';
            overlay.innerHTML = '';
            // The chip loads its image first; send must not see it busy.
            slot.innerHTML = `<button type="button" class="frame-chip" aria-busy="true"><img src="blob:x" alt=""></button>`;
            setTimeout(() => slot.querySelector('button')!.setAttribute('aria-busy', 'false'), 500);
            // The upload also shows in the project grid, loading, for a while longer.
            const tile = document.createElement('div');
            tile.className = 'loading-percentage';
            tile.textContent = '40%';
            document.body.append(tile);
            setTimeout(() => tile.remove(), 2_000);
          });
        });
        document.body.append(input);
      });
    });
  }
  return filled;
}

async function attach(names: string[]) {
  const sha256 = await sha256OfBytes(bytes);
  bridge = createSiteHarness(FLOW_BRIDGE_CONFIG, (msg) =>
    msg.type === 'gv.bridge.blob.read' ? { ok: true, base64: encodeBase64(bytes) } : undefined,
  );
  bridge.start('composer.attach', {
    blobs: names.map((name, i) => ({
      blobId: `b${i}`,
      name,
      size: bytes.length,
      sha256,
      mime: 'image/png',
    })),
  });
  await untilSettled(() => Boolean(bridge.outcome()));
  return bridge.outcome();
}

describe('Google Flow composer.attach in frames mode', () => {
  it('puts the first image in Start and the second in End', async () => {
    const filled = mountFrames(false);
    expect(await attach(['start.png', 'end.png'])).toMatchObject({
      ok: true,
      data: { attached: [{ name: 'start.png' }, { name: 'end.png' }] },
    });
    expect(filled).toEqual({ Start: 'start.png', End: 'end.png' });
  });

  it('counts filled frame slots at send, since they show no file names', async () => {
    mountFrames(false);
    await attach(['start.png', 'end.png']);
    bridge.start('composer.send', {
      text: 'Push in',
      expectAttachments: ['start.png', 'end.png'],
    });
    await untilSettled(() => Boolean(bridge.outcome()));
    expect(['attachment-rejected', 'composer-busy']).not.toContain(errorCode(bridge.outcome()));

    bridge.start('composer.send', {
      text: 'Push in',
      expectAttachments: ['start.png', 'end.png', 'extra.png'],
    });
    await untilSettled(() => Boolean(bridge.outcome()));
    expect(errorCode(bridge.outcome())).toBe('attachment-rejected');
  });

  it('does not count the frame thumbnails in the composer as generated media', async () => {
    mountFrames(false);
    await attach(['start.png', 'end.png']);
    const grid = document.createElement('main');
    grid.innerHTML = `<img alt="Generated video thumbnail" src="https://flow.google.com/asb/clip">`;
    document.body.prepend(grid);
    grid.append(document.querySelector('flow-base-prompt-box')!);
    expect(readFlowGeneratedMedia().map((m) => m.label)).toEqual(['Generated video thumbnail']);
  });

  it('takes the new clip from the front of the grid, where Flow lists the newest', async () => {
    mountFrames(false);
    const grid = document.createElement('main');
    grid.innerHTML = `<img alt="end upload" src="https://flow.google.com/asb/end"><img alt="start upload" src="https://flow.google.com/asb/start">`;
    document.body.prepend(grid);
    bridge = createSiteHarness(FLOW_BRIDGE_CONFIG, () => undefined);
    const projectId = '55555555-6666-7777-8888-999999999999';
    bridge.start('turns.waitReply', {
      conversationId: projectId,
      afterUserTurnKey: 'flow-batch-2',
      stableMs: 200,
    });
    await vi.advanceTimersByTimeAsync(600);
    expect(bridge.outcome()).toBeUndefined();
    grid.insertAdjacentHTML(
      'afterbegin',
      `<img alt="Generated video thumbnail" src="https://flow.google.com/asb/clip">`,
    );
    await untilSettled(() => Boolean(bridge.outcome()));
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: { assistantTurnKey: 'flow-gen-2-3' },
    });

    bridge.start('turns.read', { conversationId: projectId, assistantTurnKey: 'flow-gen-2-3' });
    await untilSettled(() => Boolean(bridge.outcome()));
    const read = JSON.stringify(bridge.outcome());
    expect(read).toContain('Generated video thumbnail');
    expect(read).not.toContain('upload');
  });

  it('stops for the person at the image-rights notice and never agrees', async () => {
    mountFrames(true);
    let agreed = false;
    document.addEventListener('click', (event) => {
      if ((event.target as HTMLElement).textContent === 'I agree') agreed = true;
    });
    const outcome = await attach(['start.png']);
    expect(errorCode(outcome)).toBe('permission-missing');
    expect(agreed).toBe(false);
  });

  it('refuses a third image', async () => {
    mountFrames(false);
    expect(errorCode(await attach(['a.png', 'b.png', 'c.png']))).toBe('bad-request');
  });
});
