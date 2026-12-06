import { expect, it, vi } from 'vitest';

import { PluginHost } from '@/features/plugins/runtime/PluginHost';
import {
  StaticSource,
  manifest,
  mockState,
  fireStateChange,
} from '@/features/plugins/runtime/PluginHost.testHarness';
import {
  registerNativeHandler,
  type NativeHandler,
} from '@/features/plugins/runtime/nativeHandlers';
import { PluginScope } from '@/features/plugins/runtime/pluginScope';

import { lazyNativeHandler } from './lazyNativeHandler';

it('mounts a ready plugin and processes a disable while another plugin is still loading', async () => {
  const slow = Promise.withResolvers<NativeHandler>();
  const fast = vi.fn();
  const late = vi.fn();
  const enabled = { enabled: true, installedAt: 1 };
  mockState({ 'voyager.slow': enabled, 'voyager.fast': enabled });
  registerNativeHandler(
    'voyager.slow',
    lazyNativeHandler(() => slow.promise),
  );
  registerNativeHandler('voyager.fast', { activate: fast });
  const host = new PluginHost({
    url: 'https://claude.ai/chat/1',
    sources: [
      new StaticSource(
        ['voyager.slow', 'voyager.fast'].map((id) => manifest(['https://claude.ai/*'], id)),
      ),
    ],
  });
  const starting = host.start();
  try {
    await vi.waitFor(() => expect(fast).toHaveBeenCalledOnce());
    fireStateChange({ 'voyager.slow': { ...enabled, enabled: false }, 'voyager.fast': enabled });
    await vi.waitFor(() =>
      expect(host.getStatuses().find((s) => s.id === 'voyager.slow')?.kind).toBe('ready'),
    );
  } finally {
    slow.resolve({ activate: late });
    await starting;
    host.stop();
  }
  expect(late).not.toHaveBeenCalled();
});

it('retries an import on remount and activates with the latest settings', async () => {
  const pending = Promise.withResolvers<NativeHandler>();
  const load = vi
    .fn()
    .mockRejectedValueOnce(new Error('temporarily unavailable'))
    .mockReturnValue(pending.promise);
  const handler = lazyNativeHandler(load, true);
  const scope = new PluginScope();
  await expect(handler.activate!(scope, {}, null)).rejects.toThrow('temporarily unavailable');
  await scope.dispose();
  const next = new PluginScope();
  const ready = handler.activate!(next, { mode: 'first' }, null);
  handler.updateSettings!({ mode: 'second' });
  const activate = vi.fn();
  pending.resolve({ activate });
  await ready;
  expect(activate).toHaveBeenCalledWith(next, { mode: 'second' }, null);
  await next.dispose();
});
