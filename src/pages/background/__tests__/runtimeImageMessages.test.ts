import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { MAX_RUNTIME_IMAGE_BYTES } from '@/core/utils/runtimeImageFetch';

import { handleRuntimeImageMessage } from '../runtimeImageMessages';

const target = vi.hoisted(() => ({ value: 'chrome' }));
vi.mock('@/core/utils/browser', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/core/utils/browser')>()),
  getVoyagerBuildTarget: () => target.value,
}));

const url = 'https://lh3.googleusercontent.com/private/image.png';
const sender = {
  id: 'test-extension-id',
  tab: { id: 7, url: 'https://gemini.google.com/u/1/app/abc' },
};
const fetchImage = vi.fn<typeof fetch>();

function response(body: BodyInit | null, type = 'image/png', finalUrl = url): Response {
  const result = new Response(body, { headers: { 'Content-Type': type } });
  Object.defineProperty(result, 'url', { value: finalUrl });
  return result;
}

beforeEach(() => {
  fetchImage.mockReset();
  vi.stubGlobal('fetch', fetchImage);
});
afterEach(() => {
  vi.unstubAllGlobals();
  target.value = 'chrome';
});

describe('privileged runtime image relay', () => {
  it.each([
    { ...sender, id: 'another-extension' },
    { id: sender.id },
    { id: sender.id, tab: { id: 7 } },
  ])('does not fetch on behalf of an untrusted or unidentified page %#', async (untrusted) => {
    expect(await handleRuntimeImageMessage({ type: 'gv.fetchImage', url }, untrusted)).toEqual({
      ok: false,
      error: 'untrusted_sender',
    });
    expect(fetchImage).not.toHaveBeenCalled();
  });

  it.each([
    'https://accounts.google.com/private',
    'https://evil-googleusercontent.com/private',
    'http://lh3.googleusercontent.com/image.png',
    'https://user:password@lh3.googleusercontent.com/image.png',
  ])('rejects disallowed targets before any fetch: %s', async (target) => {
    expect(await handleRuntimeImageMessage({ type: 'gv.fetchImage', url: target }, sender)).toEqual(
      {
        ok: false,
        error: 'url_not_allowed',
      },
    );
    expect(fetchImage).not.toHaveBeenCalled();
  });

  it('leaves a host Safari has not granted to the page-world route, so Safari never prompts', async () => {
    target.value = 'safari';
    const contains = vi.fn(async () => false);
    vi.stubGlobal('chrome', { ...chrome, permissions: { contains } });
    expect(await handleRuntimeImageMessage({ type: 'gv.fetchImage', url }, sender)).toEqual({
      ok: false,
      error: 'host_not_granted',
    });
    expect(contains).toHaveBeenCalledWith({
      origins: ['https://lh3.googleusercontent.com/*'],
    });
    expect(fetchImage).not.toHaveBeenCalled();
  });

  it('checks an image on a port by its host, as match patterns take no port', async () => {
    target.value = 'safari';
    const contains = vi.fn(async ({ origins }: { origins: string[] }) => {
      if (origins.some((origin) => /:\d+\//.test(origin))) throw new Error('Invalid match pattern');
      return false;
    });
    vi.stubGlobal('chrome', { ...chrome, permissions: { contains } });
    const ported = 'https://lh3.googleusercontent.com:8443/image.png';
    expect(await handleRuntimeImageMessage({ type: 'gv.fetchImage', url: ported }, sender)).toEqual(
      { ok: false, error: 'host_not_granted' },
    );
    expect(contains).toHaveBeenCalledWith({ origins: ['https://lh3.googleusercontent.com/*'] });
    expect(fetchImage).not.toHaveBeenCalled();
  });

  it('still fetches a host Safari has granted', async () => {
    target.value = 'safari';
    vi.stubGlobal('chrome', { ...chrome, permissions: { contains: vi.fn(async () => true) } });
    fetchImage.mockResolvedValue(response(new Uint8Array([1, 2, 3])));
    expect(await handleRuntimeImageMessage({ type: 'gv.fetchImage', url }, sender)).toMatchObject({
      ok: true,
    });
  });

  it('returns a bounded streamed image and normalizes its media type', async () => {
    fetchImage.mockResolvedValue(response(new Uint8Array([1, 2, 3]), 'Image/PNG; charset=binary'));
    expect(await handleRuntimeImageMessage({ type: 'gv.fetchImage', url }, sender)).toEqual({
      ok: true,
      contentType: 'image/png',
      base64: 'AQID',
      data: 'data:image/png;base64,AQID',
    });
  });

  it('preserves authenticated fetch fallback for same-origin images', async () => {
    const local = 'https://gemini.google.com/image.png';
    fetchImage
      .mockResolvedValueOnce(new Response(null, { status: 403 }))
      .mockResolvedValueOnce(response(new Uint8Array([1]), 'image/png', local));
    expect(
      await handleRuntimeImageMessage({ type: 'gv.fetchImage', url: local }, sender),
    ).toMatchObject({
      ok: true,
    });
    expect(fetchImage.mock.calls.map(([, options]) => options?.credentials)).toEqual([
      'include',
      'omit',
    ]);
  });

  it.each([
    ['redirect to another host', 'image/png', 'https://accounts.google.com/private'],
    ['HTML returned by a media host', 'text/html', url],
  ])('rejects %s', async (_label, mediaType, finalUrl) => {
    fetchImage.mockResolvedValue(response(new Uint8Array([1]), mediaType, finalUrl));
    expect(await handleRuntimeImageMessage({ type: 'gv.fetchImage', url }, sender)).toEqual({
      ok: false,
      error: 'unexpected_content',
    });
  });

  it('rejects an excessive declared length without reading its body', async () => {
    const result = response(new Uint8Array([1]));
    result.headers.set('Content-Length', String(MAX_RUNTIME_IMAGE_BYTES + 1));
    fetchImage.mockResolvedValue(result);
    expect(await handleRuntimeImageMessage({ type: 'gv.fetchImage', url }, sender)).toEqual({
      ok: false,
      error: 'unexpected_content',
    });
    expect(result.bodyUsed).toBe(false);
  });

  it('cancels an oversized stream even when its declared length is misleading', async () => {
    const cancelled = vi.fn();
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array(MAX_RUNTIME_IMAGE_BYTES));
        controller.enqueue(new Uint8Array([1]));
      },
      cancel: cancelled,
    });
    const result = response(stream);
    result.headers.set('Content-Length', '1');
    fetchImage.mockResolvedValue(result);
    expect(await handleRuntimeImageMessage({ type: 'gv.fetchImage', url }, sender)).toEqual({
      ok: false,
      error: 'unexpected_content',
    });
    expect(cancelled).toHaveBeenCalledOnce();
  });

  it('rejects an empty image body', async () => {
    fetchImage.mockResolvedValue(response(new Uint8Array()));
    expect(await handleRuntimeImageMessage({ type: 'gv.fetchImage', url }, sender)).toEqual({
      ok: false,
      error: 'unexpected_content',
    });
  });

  it.each([
    { contentType: 'text/html', base64: 'AQID', finalUrl: url },
    { contentType: 'image/png', base64: 'AQID', finalUrl: 'https://accounts.google.com/private' },
    { contentType: 'image/png', base64: 'AQID,<svg onload=x>', finalUrl: url },
    { contentType: 'image/png', base64: 'AQI', finalUrl: url },
    { contentType: 'image/png', base64: 123, finalUrl: url },
    {
      contentType: 'image/png',
      base64: 'A'.repeat(Math.ceil(((MAX_RUNTIME_IMAGE_BYTES + 1) * 4) / 3)),
      finalUrl: url,
    },
  ])('validates image results returned from the page realm %#', async (result) => {
    vi.stubGlobal('chrome', {
      ...chrome,
      scripting: { executeScript: vi.fn().mockResolvedValue([{ result }]) },
    });
    expect(await handleRuntimeImageMessage({ type: 'gv.fetchImageViaPage', url }, sender)).toEqual({
      ok: false,
      error: 'page_fetch_failed',
    });
  });
});
