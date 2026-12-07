import React, { act } from 'react';
import { type Root, createRoot } from 'react-dom/client';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

import {
  FLOW_LOCAL_BRIDGE_PLUGIN_ID,
  GEMINI_LOCAL_BRIDGE_PLUGIN_ID,
} from '@/features/plugins/builtin/googleAiLocalBridge/manifests';
import type { TranslationKey } from '@/utils/translations';

import { useBridgePluginEnabled } from '../../hooks/useBridgeStatus';
import { GoogleAiBridgeCard } from '../GoogleAiBridgeCard';

type StateCallback = (state: Record<string, { enabled: boolean }>) => void;

const mocks = vi.hoisted(() => ({
  pluginState: {} as Record<string, { enabled: boolean }>,
  grantedOrigins: new Set<string>(),
  subscribers: [] as StateCallback[],
  buildTarget: vi.fn(() => 'chrome'),
  optionalHosts: vi.fn(() => true),
  runtimeSendMessage: vi.fn(async () => ({ ok: true })),
  permissionRequest: vi.fn(),
  permissionContains: vi.fn(),
}));

vi.mock('webextension-polyfill', () => ({
  default: {
    runtime: { sendMessage: mocks.runtimeSendMessage },
    permissions: {
      request: mocks.permissionRequest,
      contains: mocks.permissionContains,
      onAdded: { addListener: vi.fn(), removeListener: vi.fn() },
      onRemoved: { addListener: vi.fn(), removeListener: vi.fn() },
    },
  },
}));

vi.mock('@/features/plugins/storage/pluginState', () => ({
  loadPluginState: vi.fn(async () => mocks.pluginState),
  setPluginEnabled: vi.fn(async (id: string, enabled: boolean) => {
    mocks.pluginState = { ...mocks.pluginState, [id]: { enabled } };
    for (const cb of mocks.subscribers) cb(mocks.pluginState);
  }),
  subscribePluginState: (cb: StateCallback) => {
    mocks.subscribers.push(cb);
    return () => {
      mocks.subscribers = mocks.subscribers.filter((entry) => entry !== cb);
    };
  },
}));

vi.mock('@/core/utils/browser', () => ({
  getVoyagerBuildTarget: mocks.buildTarget,
  supportsOptionalHostPermissions: mocks.optionalHosts,
  browserSupportsDynamicContentScriptRegistration: () => true,
  supportsDynamicContentScriptRegistration: () => true,
  isFirefox: () => false,
}));

const t = (key: TranslationKey): string => key;

let container: HTMLElement;
let root: Root;

async function flush(): Promise<void> {
  for (let i = 0; i < 5; i += 1) {
    await act(async () => {
      await Promise.resolve();
    });
  }
}

beforeEach(() => {
  mocks.pluginState = {};
  mocks.grantedOrigins = new Set();
  mocks.subscribers = [];
  mocks.buildTarget.mockReturnValue('chrome');
  mocks.optionalHosts.mockReturnValue(true);
  mocks.runtimeSendMessage.mockClear();
  mocks.permissionContains.mockImplementation(async ({ origins }: { origins: string[] }) =>
    origins.some((origin) => mocks.grantedOrigins.has(origin)),
  );
  mocks.permissionRequest.mockImplementation(async ({ origins }: { origins: string[] }) => {
    for (const origin of origins) mocks.grantedOrigins.add(origin);
    return true;
  });

  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  container.remove();
});

async function renderCard(): Promise<void> {
  await act(async () => {
    root.render(React.createElement(GoogleAiBridgeCard, { t }));
  });
  await flush();
}

describe('GoogleAiBridgeCard', () => {
  it('renders all 4 Google AI sites and hides itself on Safari', async () => {
    await renderCard();
    const card = container.querySelector('[data-testid="google-ai-bridge-card"]');
    expect(card).not.toBeNull();
    expect(container.querySelector('[data-bridge-site="gemini"]')).not.toBeNull();
    expect(container.querySelector('[data-bridge-site="flow"]')).not.toBeNull();
    expect(container.querySelector('[data-bridge-site="flowmusic"]')).not.toBeNull();
    expect(container.querySelector('[data-bridge-site="notebooklm"]')).not.toBeNull();

    mocks.buildTarget.mockReturnValue('safari');
    await renderCard();
    expect(container.querySelector('[data-testid="google-ai-bridge-card"]')).toBeNull();
  });

  it('toggles gemini without optional permissions and requests origins for flow', async () => {
    await renderCard();
    const geminiToggle = container.querySelector<HTMLInputElement>(
      '[data-bridge-site="gemini"] input[type="checkbox"]',
    );
    expect(geminiToggle).not.toBeNull();
    await act(async () => {
      geminiToggle!.click();
    });
    await flush();
    expect(mocks.pluginState[GEMINI_LOCAL_BRIDGE_PLUGIN_ID]?.enabled).toBe(true);
    expect(mocks.permissionRequest).not.toHaveBeenCalled();

    const flowToggle = container.querySelector<HTMLInputElement>(
      '[data-bridge-site="flow"] input[type="checkbox"]',
    );
    await act(async () => {
      flowToggle!.click();
    });
    await flush();
    expect(mocks.permissionRequest).toHaveBeenCalledWith({
      origins: ['https://flow.google.com/*'],
    });
    expect(mocks.pluginState[FLOW_LOCAL_BRIDGE_PLUGIN_ID]?.enabled).toBe(true);
  });

  it('shows grant access button when optional site is enabled without permission and reverts denied toggle', async () => {
    mocks.pluginState = { [FLOW_LOCAL_BRIDGE_PLUGIN_ID]: { enabled: true } };
    await renderCard();
    const grantBtn = [...container.querySelectorAll('button')].find(
      (btn) => btn.textContent === 'bridgeSiteGrantAccess',
    );
    expect(grantBtn).not.toBeUndefined();
    await act(async () => {
      grantBtn!.click();
    });
    await flush();
    expect(mocks.permissionRequest).toHaveBeenCalledWith({
      origins: ['https://flow.google.com/*'],
    });

    mocks.permissionRequest.mockResolvedValueOnce(false);
    const flowMusicToggle = container.querySelector<HTMLInputElement>(
      '[data-bridge-site="flowmusic"] input[type="checkbox"]',
    );
    await act(async () => {
      flowMusicToggle!.click();
    });
    await flush();
    expect(container.textContent).toContain('pluginPermissionDenied');
  });
});

describe('useBridgePluginEnabled', () => {
  it('returns true when any of the 5 bridge plugins is enabled', async () => {
    function Probe() {
      const on = useBridgePluginEnabled();
      return React.createElement('span', { 'data-enabled': String(on) });
    }
    await act(async () => {
      root.render(React.createElement(Probe));
    });
    await flush();
    expect(container.querySelector('span')?.dataset.enabled).toBe('false');

    await act(async () => {
      mocks.pluginState = { [GEMINI_LOCAL_BRIDGE_PLUGIN_ID]: { enabled: true } };
      for (const cb of mocks.subscribers) cb(mocks.pluginState);
    });
    await flush();
    expect(container.querySelector('span')?.dataset.enabled).toBe('true');
  });
});
