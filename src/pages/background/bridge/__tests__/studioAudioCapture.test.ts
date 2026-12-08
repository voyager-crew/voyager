// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { STUDIO_CAPTURE_ATTR } from '@/features/bridge/runtimeMessages';

import { captureStudioDownloadUrl } from '../studioAudioCapture';

const NONCE = 'Zq3vYH0xk2Fd8aW1pL6sTg9b';
const AUDIO = 'https://lh3.googleusercontent.com/notebooklm/AB12=dv-mp2?authuser=0';

type Injected = (...args: unknown[]) => Promise<unknown>;

/** Runs the injected function in this jsdom page, as MAIN-world injection would. */
function stubExecuteScript(): void {
  const executeScript = vi.fn(async ({ func, args }: { func: Injected; args: unknown[] }) => [
    { result: await func(...args) },
  ]);
  vi.stubGlobal('chrome', { ...globalThis.chrome, scripting: { executeScript } });
}

function markedItem(onClick: () => void, nonce = NONCE): HTMLElement {
  const item = document.createElement('button');
  item.setAttribute(STUDIO_CAPTURE_ATTR, nonce);
  item.addEventListener('click', onClick);
  document.body.append(item);
  return item;
}

describe('captureStudioDownloadUrl', () => {
  let pageOpen: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    document.body.innerHTML = '';
    pageOpen = vi.fn(() => null);
    window.open = pageOpen as unknown as typeof window.open;
    stubExecuteScript();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('keeps the NotebookLM address the marked item opens and restores window.open', async () => {
    markedItem(() => window.open(AUDIO, '_blank'));
    await expect(captureStudioDownloadUrl(1, NONCE, 1_000)).resolves.toEqual({
      kind: 'captured',
      url: AUDIO,
    });
    expect(pageOpen).not.toHaveBeenCalled();
    expect(window.open).toBe(pageOpen);
  });

  it('waits for an address the page opens after an await', async () => {
    markedItem(() => {
      void Promise.resolve().then(() => window.open(AUDIO));
    });
    await expect(captureStudioDownloadUrl(1, NONCE, 1_000)).resolves.toMatchObject({
      kind: 'captured',
    });
  });

  it('lets every other window.open through and keeps nothing from it', async () => {
    vi.useFakeTimers();
    markedItem(() => window.open('https://accounts.google.com/', '_blank'));
    const pending = captureStudioDownloadUrl(1, NONCE, 500);
    await vi.advanceTimersByTimeAsync(600);
    await expect(pending).resolves.toEqual({ kind: 'not-opened' });
    expect(pageOpen).toHaveBeenCalledWith('https://accounts.google.com/', '_blank');
    expect(window.open).toBe(pageOpen);
  });

  it('stops as soon as the content side removes the mark', async () => {
    const item = markedItem(() => undefined);
    const pending = captureStudioDownloadUrl(1, NONCE, 60_000);
    await Promise.resolve();
    item.removeAttribute(STUDIO_CAPTURE_ATTR);
    await expect(pending).resolves.toEqual({ kind: 'not-opened' });
    window.open(AUDIO);
    expect(pageOpen).toHaveBeenCalledWith(AUDIO);
  });

  it('clicks nothing unless exactly one element carries the nonce', async () => {
    const clicks = vi.fn();
    markedItem(clicks);
    markedItem(clicks);
    await expect(captureStudioDownloadUrl(1, NONCE, 1_000)).resolves.toEqual({
      kind: 'not-opened',
    });
    document.body.innerHTML = '';
    markedItem(clicks, 'another-nonce-value-0123456789');
    await expect(captureStudioDownloadUrl(1, NONCE, 1_000)).resolves.toEqual({
      kind: 'not-opened',
    });
    expect(clicks).not.toHaveBeenCalled();
  });

  it('refuses a malformed nonce without injecting anything', async () => {
    await expect(captureStudioDownloadUrl(1, '"], *', 1_000)).resolves.toEqual({
      kind: 'not-opened',
    });
    expect(chrome.scripting.executeScript).not.toHaveBeenCalled();
  });
});
