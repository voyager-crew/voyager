import { afterEach, expect, it, vi } from 'vitest';

import { SyncService } from '@/features/contextSync/services/SyncService';

import { handlePageRuntimeMessage } from '../pageRuntimeMessages';

const sender = {
  id: chrome.runtime.id,
  frameId: 0,
  url: 'https://gemini.google.com/app/test',
};
const ok = { ok: true, json: async () => ({ status: 'success' }) };
const url = 'http://127.0.0.1:3030/sync';
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('only accepts messages from our top-frame Gemini conversations', async () => {
  const fetcher = vi.fn().mockResolvedValue(ok);
  vi.stubGlobal('fetch', fetcher);
  const request = { type: 'gv.syncToIDE', url, data: [{ text: 'fixture' }] };
  for (const source of [
    { ...sender, id: 'other' },
    { ...sender, frameId: 1 },
    { ...sender, url: 'https://example.org/' },
    { ...sender, url: undefined },
    { ...sender, tab: { url: 'https://example.org/' } as chrome.tabs.Tab },
    // A Gemini tab does not vouch for a sending page that is not Gemini.
    {
      ...sender,
      url: 'https://aistudio.google.com/prompts/new_chat',
      tab: { url: 'https://gemini.google.com/app/test' } as chrome.tabs.Tab,
    },
  ]) {
    expect(await handlePageRuntimeMessage(request, source)).toMatchObject({ ok: false });
    expect(
      await handlePageRuntimeMessage({ type: 'gv.checkSyncStatus', url }, source),
    ).toMatchObject({ ok: false });
  }
  expect(fetcher).not.toHaveBeenCalled();
  expect(await handlePageRuntimeMessage(request, sender)).toMatchObject({ ok: true });
  // Firefox/Safari can report an empty tab URL alongside the real frame URL.
  expect(
    await handlePageRuntimeMessage(request, { ...sender, tab: { url: '' } as chrome.tabs.Tab }),
  ).toMatchObject({ ok: true });
});

it('rejects noncanonical CoBridge destinations and non-array payloads before fetching', async () => {
  const fetcher = vi.fn().mockResolvedValue(ok);
  vi.stubGlobal('fetch', fetcher);
  for (const type of ['gv.syncToIDE', 'gv.checkSyncStatus']) {
    for (const endpoint of [
      undefined,
      {},
      url + '?from=test',
      url + '#extra',
      url + '/other',
      'http://localhost:3030/sync',
      'http://127.0.0.1:0/sync',
      'http://127.0.0.1:03030/sync',
      'http://127.0.0.1:65536/sync',
      'https://example.test/sync',
      'http://127.0.0.1:3030@elsewhere.test/sync',
    ]) {
      expect(
        await handlePageRuntimeMessage({ type, url: endpoint, data: [] }, sender),
      ).toMatchObject({ ok: false });
    }
  }
  for (const badData of [undefined, null, 'not-an-array', {}]) {
    expect(
      await handlePageRuntimeMessage({ type: 'gv.syncToIDE', url, data: badData }, sender),
    ).toMatchObject({ ok: false });
  }
  expect(fetcher).not.toHaveBeenCalled();
});

it('keeps the manual CoBridge contract and omits credentials and redirects for both methods', async () => {
  const fetcher = vi.fn().mockResolvedValue(ok);
  vi.stubGlobal('fetch', fetcher);
  const data = [{ text: 'fixture' }];
  expect(await handlePageRuntimeMessage({ type: 'gv.syncToIDE', url, data }, sender)).toEqual({
    ok: true,
    data: { status: 'success' },
  });
  expect(await handlePageRuntimeMessage({ type: 'gv.checkSyncStatus', url }, sender)).toEqual({
    ok: true,
  });
  const safe = { credentials: 'omit', redirect: 'error', signal: expect.anything() };
  expect(fetcher).toHaveBeenNthCalledWith(
    1,
    url,
    expect.objectContaining({ ...safe, method: 'POST', body: JSON.stringify(data) }),
  );
  expect(fetcher).toHaveBeenNthCalledWith(
    2,
    url,
    expect.objectContaining({ ...safe, method: 'GET' }),
  );
});

it('rejects invalid stored ports in SyncService while accepting unset and decimal string ports', async () => {
  const sendMessage = vi.mocked(chrome.runtime.sendMessage).mockResolvedValue({
    ok: true,
    data: { status: 'success' },
  } as never);
  const get = vi.mocked(chrome.storage.sync.get);
  const service = SyncService.getInstance();

  for (const bad of [null, '', {}, 0, 65536, 3030.5, '03030', 'abc']) {
    get.mockResolvedValueOnce({ contextSyncPort: bad } as never);
    await expect(service.syncToIDE([])).rejects.toThrow('Invalid CoBridge port');
  }
  expect(sendMessage).not.toHaveBeenCalled();

  get.mockResolvedValueOnce({} as never);
  await service.syncToIDE([]);
  expect(sendMessage).toHaveBeenLastCalledWith({ type: 'gv.syncToIDE', url, data: [] });

  get.mockResolvedValueOnce({ contextSyncPort: '4040' } as never);
  await service.syncToIDE([]);
  expect(sendMessage).toHaveBeenLastCalledWith({
    type: 'gv.syncToIDE',
    url: 'http://127.0.0.1:4040/sync',
    data: [],
  });
});
