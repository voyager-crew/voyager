import './pluginManagerHarness';
import React, { act } from 'react';

import { beforeEach, describe, expect, it, vi } from 'vitest';

import { PluginManager } from '../PluginManager';
import {
  buildTarget,
  container,
  root,
  widthPlugin,
  PLUGIN_ID,
  pluginState,
  permissionOrigins,
  permissionContains,
  permissionListeners,
  permissionRequest,
  runtimeSendMessage,
  setPluginEnabled,
  supportsDynamicRegistration,
} from './pluginManagerHarness';

const { markSiteIncluded } = vi.hoisted(() => ({
  markSiteIncluded: vi.fn(async () => {}),
}));

vi.mock('@/core/services/CloudSyncScope', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/core/services/CloudSyncScope')>()),
  markSiteIncluded,
}));

describe('PluginManager host permission flow', () => {
  beforeEach(() => {
    pluginState.current = { [PLUGIN_ID]: { enabled: false, installedAt: 0 } };
    permissionOrigins.mockReturnValue(['https://chatgpt.com/*']);
  });

  it('reuses an existing site grant without requesting permission again', async () => {
    permissionContains.mockResolvedValue(true);
    await act(async () => {
      root.render(
        React.createElement(PluginManager, {
          manifests: [widthPlugin],
          activeUrl: 'https://chatgpt.com/c/current',
        }),
      );
      await Promise.resolve();
    });

    const toggle = container.querySelector<HTMLInputElement>('input[aria-label="Test · Width"]');
    if (!toggle) throw new Error('Expected plugin toggle');
    await act(async () => {
      toggle.click();
      await Promise.resolve();
    });

    expect(permissionContains).toHaveBeenCalledWith({ origins: ['https://chatgpt.com/*'] });
    expect(permissionRequest).not.toHaveBeenCalled();
    expect(setPluginEnabled).toHaveBeenCalledWith(PLUGIN_ID, true);
  });

  it('persists enable intent and explicitly reconciles after the host grant resolves', async () => {
    let resolvePermission: (granted: boolean) => void = () => {};
    permissionRequest.mockReturnValue(
      new Promise<boolean>((resolve) => {
        resolvePermission = resolve;
      }),
    );
    await act(async () => {
      root.render(
        React.createElement(PluginManager, {
          manifests: [widthPlugin],
          activeUrl: 'https://chatgpt.com/c/current',
        }),
      );
      await Promise.resolve();
    });

    const toggle = container.querySelector<HTMLInputElement>('input[aria-label="Test · Width"]');
    if (!toggle) throw new Error('Expected plugin toggle');
    await act(async () => {
      toggle.click();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(setPluginEnabled).toHaveBeenCalledWith(PLUGIN_ID, true);
    expect(permissionRequest).toHaveBeenCalledWith({ origins: ['https://chatgpt.com/*'] });
    expect(setPluginEnabled.mock.invocationCallOrder[0]).toBeLessThan(
      permissionRequest.mock.invocationCallOrder[0],
    );

    await act(async () => {
      resolvePermission(true);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(runtimeSendMessage).toHaveBeenCalledWith({ type: 'gv.plugins.syncContentScripts' });
    expect(permissionRequest.mock.invocationCallOrder[0]).toBeLessThan(
      runtimeSendMessage.mock.invocationCallOrder[0],
    );
  });

  it('refuses the host grant when dynamic registration is unavailable', async () => {
    supportsDynamicRegistration.mockReturnValue(false);
    await act(async () => {
      root.render(
        React.createElement(PluginManager, {
          manifests: [widthPlugin],
          activeUrl: 'https://chatgpt.com/c/current',
        }),
      );
      await Promise.resolve();
    });

    const toggle = container.querySelector<HTMLInputElement>('input[aria-label="Test · Width"]');
    if (!toggle) throw new Error('Expected plugin toggle');
    await act(async () => {
      toggle.click();
      await Promise.resolve();
    });

    expect(permissionRequest).not.toHaveBeenCalled();
    expect(setPluginEnabled).not.toHaveBeenCalledWith(PLUGIN_ID, true);
  });

  it('repairs a missing companion-origin grant for an already-enabled plugin', async () => {
    pluginState.current = { [PLUGIN_ID]: { enabled: true, installedAt: 0 } };
    permissionOrigins.mockReturnValue([
      'https://claude.ai/*',
      'https://*.frame.claudeusercontent.com/*',
    ]);
    permissionContains.mockResolvedValue(false);

    await act(async () => {
      root.render(
        React.createElement(PluginManager, {
          manifests: [widthPlugin],
          activeUrl: 'https://claude.ai/code/artifact/example',
        }),
      );
      await Promise.resolve();
      await Promise.resolve();
    });

    const repairButton = Array.from(container.querySelectorAll('button')).find(
      (button) => button.textContent === 'pluginGrantRequiredAccess',
    );
    if (!repairButton) throw new Error('Expected permission repair button');
    expect(container.querySelector('input[type="range"]')).not.toBeNull();

    await act(async () => {
      repairButton.click();
      await Promise.resolve();
    });

    expect(permissionRequest).toHaveBeenCalledWith({
      origins: ['https://claude.ai/*', 'https://*.frame.claudeusercontent.com/*'],
    });
    expect(runtimeSendMessage).toHaveBeenCalledWith({ type: 'gv.plugins.syncContentScripts' });
    expect(container.textContent).not.toContain('pluginGrantRequiredAccess');
    expect(container.querySelector('input[type="range"]')).not.toBeNull();
  });

  it('keeps the permission repair available when content-script sync fails', async () => {
    pluginState.current = { [PLUGIN_ID]: { enabled: true, installedAt: 0 } };
    permissionOrigins.mockReturnValue([
      'https://claude.ai/*',
      'https://*.frame.claudeusercontent.com/*',
    ]);
    permissionContains.mockResolvedValue(false);
    runtimeSendMessage.mockRejectedValue(new Error('background unavailable'));

    await act(async () => {
      root.render(
        React.createElement(PluginManager, {
          manifests: [widthPlugin],
          activeUrl: 'https://claude.ai/code/artifact/example',
        }),
      );
      await Promise.resolve();
      await Promise.resolve();
    });

    const repairButton = Array.from(container.querySelectorAll('button')).find(
      (button) => button.textContent === 'pluginGrantRequiredAccess',
    );
    if (!repairButton) throw new Error('Expected permission repair button');

    await act(async () => {
      repairButton.click();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(runtimeSendMessage).toHaveBeenCalledWith({ type: 'gv.plugins.syncContentScripts' });
    expect(container.textContent).toContain('pluginGrantRequiredAccess');
  });

  it('reuses the claude.ai grant in Safari instead of asking for the artifact frame', async () => {
    buildTarget.current = 'safari';
    permissionOrigins.mockReturnValue([
      'https://claude.ai/*',
      'https://*.frame.claudeusercontent.com/*',
    ]);
    permissionContains.mockImplementation(async ({ origins }: { origins: string[] }) =>
      origins.every((origin) => origin === 'https://claude.ai/*'),
    );

    await act(async () => {
      root.render(
        React.createElement(PluginManager, {
          manifests: [widthPlugin],
          activeUrl: 'https://claude.ai/chat/1',
        }),
      );
      await Promise.resolve();
      await Promise.resolve();
    });

    const toggle = container.querySelector<HTMLInputElement>('input[aria-label="Test · Width"]');
    if (!toggle) throw new Error('Expected plugin toggle');
    await act(async () => {
      toggle.click();
      await Promise.resolve();
    });

    // Only the page grant is asked for again, which Safari answers without a prompt.
    expect(permissionRequest).toHaveBeenCalledWith({ origins: ['https://claude.ai/*'] });
    expect(permissionRequest).not.toHaveBeenCalledWith(
      expect.objectContaining({
        origins: expect.arrayContaining(['https://*.frame.claudeusercontent.com/*']),
      }),
    );
    expect(setPluginEnabled).toHaveBeenCalledWith(PLUGIN_ID, true);
  });

  it('asks Safari again for a claude.ai grant revoked after it was looked up', async () => {
    buildTarget.current = 'safari';
    permissionOrigins.mockReturnValue([
      'https://claude.ai/*',
      'https://*.frame.claudeusercontent.com/*',
    ]);
    // Held when the popup looked; revoked before the click, so Safari's request is refused.
    permissionContains.mockImplementation(async ({ origins }: { origins: string[] }) =>
      origins.every((origin) => origin === 'https://claude.ai/*'),
    );
    permissionRequest.mockResolvedValue(false);

    await act(async () => {
      root.render(
        React.createElement(PluginManager, {
          manifests: [widthPlugin],
          activeUrl: 'https://claude.ai/chat/1',
        }),
      );
      await Promise.resolve();
      await Promise.resolve();
    });

    const toggle = container.querySelector<HTMLInputElement>('input[aria-label="Test · Width"]');
    if (!toggle) throw new Error('Expected plugin toggle');
    await act(async () => {
      toggle.click();
      await Promise.resolve();
    });

    expect(permissionRequest).toHaveBeenCalledWith({ origins: ['https://claude.ai/*'] });
    expect(setPluginEnabled).not.toHaveBeenCalledWith(PLUGIN_ID, true);
  });

  it('keeps Claude out of sync in Safari when only the artifact frame is newly granted', async () => {
    buildTarget.current = 'safari';
    markSiteIncluded.mockClear();
    permissionOrigins.mockReturnValue([
      'https://claude.ai/*',
      'https://*.frame.claudeusercontent.com/*',
    ]);
    // The page grant is held, but its lookup answers only after the click (the popup was refocused).
    let answerPageLookup: (held: boolean) => void = () => {};
    const pageLookup = new Promise<boolean>((resolve) => {
      answerPageLookup = resolve;
    });
    permissionContains.mockImplementation(({ origins }: { origins: string[] }) =>
      origins.every((origin) => origin === 'https://claude.ai/*')
        ? pageLookup
        : Promise.resolve(false),
    );
    permissionRequest.mockResolvedValue(true);

    await act(async () => {
      root.render(
        React.createElement(PluginManager, {
          manifests: [widthPlugin],
          activeUrl: 'https://claude.ai/chat/1',
        }),
      );
    });
    const toggle = container.querySelector<HTMLInputElement>('input[aria-label="Test · Width"]');
    if (!toggle) throw new Error('Expected plugin toggle');
    await act(async () => {
      toggle.click();
      await Promise.resolve();
    });
    await act(async () => {
      answerPageLookup(true);
      for (let turn = 0; turn < 10; turn += 1) await Promise.resolve();
    });

    // Safari asks for the page alone; the frame is left to the row's repair.
    expect(permissionRequest).toHaveBeenCalledExactlyOnceWith({ origins: ['https://claude.ai/*'] });
    expect(setPluginEnabled).toHaveBeenCalledWith(PLUGIN_ID, true);
    expect(markSiteIncluded).not.toHaveBeenCalled();
  });

  it.each([
    ['firefox', true],
    ['safari', true],
    ['safari', false],
  ] as const)(
    'after another site is removed, %s reuses the Claude page grant (still held: %s)',
    async (target, held) => {
      buildTarget.current = target;
      permissionOrigins.mockReturnValue([
        'https://claude.ai/*',
        'https://*.frame.claudeusercontent.com/*',
      ]);
      permissionContains.mockImplementation(async ({ origins }: { origins: string[] }) =>
        origins.every((origin) => origin === 'https://claude.ai/*'),
      );
      // Safari answers a grant it holds without a prompt; a revoked one is refused here.
      permissionRequest.mockResolvedValue(held);
      await act(async () => {
        root.render(
          React.createElement(PluginManager, {
            manifests: [widthPlugin],
            activeUrl: 'https://claude.ai/chat/1',
          }),
        );
        await Promise.resolve();
        await Promise.resolve();
      });

      // ChatGPT's access is removed in the browser; the lookups that follow answer after the click.
      let answer: (value: boolean) => void = () => {};
      const lookup = new Promise<boolean>((resolve) => {
        answer = resolve;
      });
      permissionContains.mockImplementation(() => lookup);
      await act(async () => {
        for (const listener of permissionListeners) listener();
      });
      const toggle = container.querySelector<HTMLInputElement>('input[aria-label="Test · Width"]');
      if (!toggle) throw new Error('Expected plugin toggle');
      await act(async () => {
        toggle.click();
        await Promise.resolve();
      });
      await act(async () => {
        answer(held);
        for (let turn = 0; turn < 10; turn += 1) await Promise.resolve();
      });

      if (target === 'firefox') {
        // Firefox cannot ask after the click, so it keeps the grant it looked up.
        expect(permissionRequest).not.toHaveBeenCalled();
      } else {
        // Safari asks for the page alone, as the click's first await, never the artifact frame.
        expect(permissionRequest).toHaveBeenCalledExactlyOnceWith({
          origins: ['https://claude.ai/*'],
        });
      }
      if (held) expect(setPluginEnabled).toHaveBeenCalledWith(PLUGIN_ID, true);
      else expect(setPluginEnabled).not.toHaveBeenCalledWith(PLUGIN_ID, true);
    },
  );

  it.each([
    ['has not answered', 'pending', true],
    ['has not answered', 'pending', false],
    ['said not granted before the page was granted', 'stale', true],
  ] as const)(
    'asks Safari for the Claude page alone when the lookup %s (%s, granted now: %s)',
    async (_, lookup, granted) => {
      buildTarget.current = 'safari';
      permissionOrigins.mockReturnValue([
        'https://claude.ai/*',
        'https://*.frame.claudeusercontent.com/*',
      ]);
      permissionContains.mockImplementation(async () =>
        lookup === 'pending' ? new Promise<boolean>(() => {}) : false,
      );
      permissionRequest.mockResolvedValue(granted);
      await act(async () => {
        root.render(
          React.createElement(PluginManager, {
            manifests: [widthPlugin],
            activeUrl: 'https://claude.ai/chat/1',
          }),
        );
        await Promise.resolve();
      });
      // A page granted now is no longer new by the time its lookup answers.
      if (lookup === 'stale') permissionContains.mockResolvedValue(true);

      const toggle = container.querySelector<HTMLInputElement>('input[aria-label="Test · Width"]');
      if (!toggle) throw new Error('Expected plugin toggle');
      await act(async () => {
        toggle.click();
        await Promise.resolve();
      });

      expect(permissionRequest).toHaveBeenCalledExactlyOnceWith({
        origins: ['https://claude.ai/*'],
      });
      if (granted && lookup === 'stale')
        expect(setPluginEnabled).toHaveBeenCalledWith(PLUGIN_ID, true);
      if (!granted) expect(setPluginEnabled).not.toHaveBeenCalledWith(PLUGIN_ID, true);
    },
  );
});
