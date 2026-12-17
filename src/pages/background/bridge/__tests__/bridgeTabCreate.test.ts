import { describe, expect, it, vi } from 'vitest';

import { createBridgeTabOpener } from '../bridgeTabCreate';

function apis() {
  return {
    createTab: vi.fn(async (_props: { url: string; active: boolean; openerTabId?: number }) => ({
      id: 7,
    })),
    updateTab: vi.fn(async () => undefined),
    activeTab: vi.fn(async (): Promise<{ id?: number } | undefined> => ({ id: 3 })),
  };
}

const URL = 'https://g.test/';

describe('bridge tab opener', () => {
  it('selects a Firefox background request in the current window, owned by the user tab', async () => {
    const api = apis();
    const tab = await createBridgeTabOpener('firefox', api)({ url: URL, active: false });
    expect(tab).toEqual({ id: 7 });
    expect(api.createTab).toHaveBeenCalledWith({ url: URL, active: true, openerTabId: 3 });
    expect(api.updateTab).toHaveBeenCalledWith(7, { autoDiscardable: false });
  });

  it('opens without an opener when Firefox has no active tab or rejects it', async () => {
    const none = apis();
    none.activeTab.mockResolvedValueOnce(undefined);
    await createBridgeTabOpener('firefox', none)({ url: URL, active: false });
    expect(none.createTab).toHaveBeenCalledWith({ url: URL, active: true });

    const rejected = apis();
    rejected.createTab.mockRejectedValueOnce(new Error('Opener tab must be in the same window'));
    await createBridgeTabOpener('firefox', rejected)({ url: URL, active: false });
    expect(rejected.createTab).toHaveBeenLastCalledWith({ url: URL, active: true });
  });

  it('opens a Firefox foreground request as asked', async () => {
    const api = apis();
    await createBridgeTabOpener('firefox', api)({ url: URL, active: true });
    expect(api.createTab).toHaveBeenCalledWith({ url: URL, active: true });
    expect(api.activeTab).not.toHaveBeenCalled();
  });

  it.each(['chrome', 'edge'] as const)('keeps %s on plain background tabs', async (browser) => {
    const api = apis();
    const tab = await createBridgeTabOpener(browser, api)({ url: URL, active: false });
    expect(tab).toEqual({ id: 7 });
    expect(api.createTab).toHaveBeenCalledWith({ url: URL, active: false });
    expect(api.activeTab).not.toHaveBeenCalled();
    expect(api.updateTab).toHaveBeenCalledWith(7, { autoDiscardable: false });
  });
});
