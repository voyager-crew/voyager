import { expect, it, vi } from 'vitest';

import { CleanupManager } from '@/core/utils/cleanupManager';

import { isPageUnloading, registerPageLifecycle } from './pageLifecycle';

it('keeps the host alive across a cancelled navigation and a cached page restore', () => {
  const manager = new CleanupManager();
  const lifetime = new AbortController();
  const stop = vi.spyOn(manager, 'executeCleanups');
  registerPageLifecycle(manager, lifetime);
  const phases: boolean[] = [];
  lifetime.signal.addEventListener('abort', () => phases.push(isPageUnloading));
  manager.registerCleanupFunction(() => phases.push(isPageUnloading));
  window.addEventListener('beforeunload', (event) => event.preventDefault(), { once: true });
  expect(window.dispatchEvent(new Event('beforeunload', { cancelable: true }))).toBe(false);
  window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }));
  window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
  expect(stop).not.toHaveBeenCalled();
  expect(lifetime.signal.aborted).toBe(false);
  window.dispatchEvent(new PageTransitionEvent('pagehide'));
  expect(stop).toHaveBeenCalledOnce();
  expect(lifetime.signal.aborted).toBe(true);
  expect(phases).toEqual([true, true]);
  expect(isPageUnloading).toBe(false);
});
