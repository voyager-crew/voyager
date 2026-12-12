import './__tests__/handoffPage';
import { describe, expect, it, vi } from 'vitest';
import browser from 'webextension-polyfill';

import {
  storedPending,
  pendingEntryCount,
  seedPending,
  createScope,
  addComposer,
  storageState,
} from './__tests__/handoffPage';
import { handoffTemporaryChat, markHandoffPageUnloading, resumePendingHandoff } from './handoff';
import { PENDING_HANDOFF_TAB_KEY } from './storage';

describe('handoff expiration and disposal', () => {
  it('removes an expired pending payload without touching the composer', async () => {
    const composer = addComposer('Current draft');
    seedPending({ mode: 'inline', text: 'Expired handoff' }, Date.now() - 60_001);

    await expect(resumePendingHandoff(createScope())).resolves.toBeNull();

    expect(composer.textContent).toBe('Current draft');
    expect(pendingEntryCount()).toBe(0);
    expect(sessionStorage.getItem(PENDING_HANDOFF_TAB_KEY)).toBeNull();
  });

  it('clears pending state when plugin disposal cancels a live handoff', async () => {
    const scope = createScope();
    history.replaceState({}, '', '/?temporary-chat=true');
    addComposer();
    const toggle = document.createElement('button');
    toggle.dataset.testid = 'temporary-chat-toggle';
    toggle.setAttribute('aria-label', 'Close temporary chat');
    document.body.appendChild(toggle);

    const handoff = handoffTemporaryChat(scope, { mode: 'inline', text: 'Do not resume later' });
    await Promise.resolve();
    const disposal = scope.dispose();

    await expect(handoff).rejects.toMatchObject({ name: 'AbortError' });
    await disposal;
    expect(pendingEntryCount()).toBe(0);
  });

  it('retains pending state when page unload aborts a live handoff', async () => {
    vi.useFakeTimers();
    const scope = createScope();
    history.replaceState({}, '', '/?temporary-chat=true');
    addComposer('Unsent draft');
    const toggle = document.createElement('button');
    toggle.dataset.testid = 'temporary-chat-toggle';
    toggle.setAttribute('aria-label', 'Close temporary chat');
    document.body.appendChild(toggle);

    const handoff = handoffTemporaryChat(scope, { mode: 'inline', text: 'Resume after reload' });
    await vi.advanceTimersByTimeAsync(0);
    expect(pendingEntryCount()).toBe(1);

    markHandoffPageUnloading();
    const rejected = expect(handoff).rejects.toMatchObject({ name: 'AbortError' });
    await scope.dispose();
    await rejected;

    expect(pendingEntryCount()).toBe(1);
    expect(storedPending()).toMatchObject({ draft: 'Unsent draft' });
    await vi.advanceTimersByTimeAsync(0);
  });

  it('retains pending state when unload happens before the storage write resolves', async () => {
    const scope = createScope();
    history.replaceState({}, '', '/?temporary-chat=true');
    addComposer('Deferred draft');
    const toggle = document.createElement('button');
    toggle.dataset.testid = 'temporary-chat-toggle';
    toggle.setAttribute('aria-label', 'Close temporary chat');
    document.body.appendChild(toggle);

    let finishWrite!: () => void;
    vi.mocked(browser.storage.local.set).mockImplementationOnce(
      (items) =>
        new Promise<void>((resolve) => {
          finishWrite = () => {
            for (const [key, value] of Object.entries(items)) storageState.set(key, value);
            resolve();
          };
        }),
    );

    const handoff = handoffTemporaryChat(scope, { mode: 'inline', text: 'Resume after reload' });
    await vi.waitFor(() => expect(finishWrite).toBeTypeOf('function'));
    markHandoffPageUnloading();
    await scope.dispose();
    finishWrite();

    await expect(handoff).rejects.toMatchObject({ name: 'AbortError' });
    expect(pendingEntryCount()).toBe(1);
    expect(storedPending()).toMatchObject({ draft: 'Deferred draft' });
  });

  it('clears pending state when plugin disposal cancels a resume', async () => {
    vi.useFakeTimers();
    const scope = createScope();
    seedPending({ mode: 'inline', text: 'Do not replay after disable' });

    const resume = resumePendingHandoff(scope);
    const rejected = expect(resume).rejects.toMatchObject({ name: 'AbortError' });
    await vi.advanceTimersByTimeAsync(0);
    await scope.dispose();
    await rejected;

    expect(pendingEntryCount()).toBe(0);
    const composer = addComposer();
    await expect(resumePendingHandoff(createScope())).resolves.toBeNull();
    expect(composer.textContent).toBe('');
  });
});
