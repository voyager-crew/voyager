import { describe, expect, it, vi } from 'vitest';

import { createBridgeTabOpener } from '../bridgeTabCreate';

function apis() {
  return {
    createTab: vi.fn(async () => ({ id: 7 })),
    updateTab: vi.fn(async () => undefined),
    createWindow: vi.fn(async () => ({ tabs: [{ id: 9 }] })),
  };
}

describe('bridge tab opener', () => {
  it('opens a Firefox background request as the only tab of its own window', async () => {
    const api = apis();
    const tab = await createBridgeTabOpener(
      'firefox',
      api,
    )({ url: 'https://g.test/', active: false });
    expect(tab).toEqual({ id: 9 });
    expect(api.createWindow).toHaveBeenCalledWith({ url: 'https://g.test/' });
    expect(api.createTab).not.toHaveBeenCalled();
    expect(api.updateTab).toHaveBeenCalledWith(9, { autoDiscardable: false });
  });

  it('opens a Firefox foreground request as a plain active tab', async () => {
    const api = apis();
    await createBridgeTabOpener('firefox', api)({ url: 'https://g.test/', active: true });
    expect(api.createTab).toHaveBeenCalledWith({ url: 'https://g.test/', active: true });
    expect(api.createWindow).not.toHaveBeenCalled();
  });

  it.each(['chrome', 'edge'] as const)('keeps %s on plain background tabs', async (browser) => {
    const api = apis();
    const tab = await createBridgeTabOpener(
      browser,
      api,
    )({ url: 'https://g.test/', active: false });
    expect(tab).toEqual({ id: 7 });
    expect(api.createTab).toHaveBeenCalledWith({ url: 'https://g.test/', active: false });
    expect(api.createWindow).not.toHaveBeenCalled();
    expect(api.updateTab).toHaveBeenCalledWith(7, { autoDiscardable: false });
  });

  it('falls back to a tab when Firefox has no windows API', async () => {
    const api = { ...apis(), createWindow: undefined };
    await createBridgeTabOpener('firefox', api)({ url: 'https://g.test/', active: false });
    expect(api.createTab).toHaveBeenCalledWith({ url: 'https://g.test/', active: false });
  });
});
