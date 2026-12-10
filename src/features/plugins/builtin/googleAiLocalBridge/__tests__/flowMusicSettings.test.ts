// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://www.flowmusic.app/" }
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FLOWMUSIC_BRIDGE_CONFIG } from '../flowmusic';
import {
  type FlowMusicSettingsState,
  mountFlowMusicSettingsMenu,
} from './flowMusicSettingsFixture';
import { type SiteHarness, createSiteHarness, errorCode, untilSettled } from './siteHarness';

vi.mock('@/core/utils/userEvent', () => ({ isUserEvent: vi.fn(() => false) }));

let bridge: SiteHarness;
let state: FlowMusicSettingsState;

beforeEach(() => {
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
  });
  Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
  document.body.innerHTML =
    '<form><textarea aria-label="Chat message"></textarea><button type="button" aria-label="Chat settings">Settings</button></form>';
  state = mountFlowMusicSettingsMenu(
    document.querySelector<HTMLElement>('button[aria-label="Chat settings"]')!,
  );
  bridge = createSiteHarness(FLOWMUSIC_BRIDGE_CONFIG);
});

afterEach(() => {
  const running = bridge?.runtime.runningTaskId;
  if (running) bridge.runtime.abort(running);
  vi.restoreAllMocks();
  vi.useRealTimers();
});

async function run(op: 'model.select' | 'tools.select', params: unknown) {
  bridge.start(op, params);
  await untilSettled(() => Boolean(bridge.outcome()));
  return bridge.outcome();
}

describe('Flow Music Chat settings', () => {
  it('sets Instrument, Ghostwriter and Producer through their submenus', async () => {
    const outcome = await run('model.select', {
      target: { mode: 'chat', model: 'Lyria 3 Pro' },
      options: { ghostwriter: 'pro', producer: 'fast' },
      capturePrevious: true,
    });
    expect(outcome).toMatchObject({
      ok: true,
      data: {
        changed: true,
        previous: { modelLabel: 'Lyria 3.5' },
        observed: { modelId: null, modelLabel: 'Lyria 3 Pro' },
        evidence: { changes: ['instrument', 'ghostwriter', 'producer'] },
      },
    });
    expect(state).toEqual({ instrument: 'Lyria 3 Pro', ghostwriter: 'Pro', producer: 'Fast' });
    expect(document.querySelector('[role="menu"]')).toBeNull();
  });

  it('closes another open menu first and never reads it as Chat settings', async () => {
    // Live 2026-12-09: a new tab can load with the account menu open.
    const account = document.createElement('div');
    account.setAttribute('role', 'menu');
    account.innerHTML =
      '<div role="menuitem">Customize Producer</div><div role="menuitem">30530 credits</div>';
    document.body.append(account);
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') account.remove();
    });
    const outcome = await run('model.select', {
      target: { mode: 'chat', model: 'Lyria 3 Pro' },
    });
    expect(outcome).toMatchObject({ ok: true, data: { changed: true } });
    expect(state.instrument).toBe('Lyria 3 Pro');
    expect(account.isConnected).toBe(false);
  });

  it('presses Chat settings, not the sidebar account button that comes first', async () => {
    const account = document.createElement('button');
    account.type = 'button';
    account.setAttribute('aria-label', 'Settings menu');
    const pressed = vi.fn();
    account.addEventListener('click', pressed);
    account.addEventListener('pointerdown', pressed);
    document.body.prepend(account);
    const outcome = await run('model.select', {
      target: { mode: 'chat', model: 'Lyria 3 Pro' },
    });
    expect(outcome).toMatchObject({ ok: true });
    expect(pressed).not.toHaveBeenCalled();
  });

  it('leaves a setting that already shows the choice, and "current" keeps the instrument', async () => {
    const outcome = await run('model.select', {
      target: { mode: 'chat', model: 'current' },
      options: { producer: 'standard' },
    });
    expect(outcome).toMatchObject({ ok: true, data: { changed: false } });
    expect(state.instrument).toBe('Lyria 3.5');
  });

  it('refuses an unknown instrument with the choices it has', async () => {
    const outcome = await run('model.select', { target: { mode: 'chat', model: 'Lyria 2' } });
    expect(errorCode(outcome)).toBe('model-not-found');
    expect(outcome).toMatchObject({
      ok: false,
      error: { details: { available: ['Lyria 3.5', 'Lyria 3 Pro'] } },
    });
    expect(document.querySelector('[role="menu"]')).toBeNull();
  });

  it('does not take "Lyria 3" as Lyria 3.5', async () => {
    await run('model.select', { target: { mode: 'chat', model: 'Lyria 3' } });
    expect(state.instrument).toBe('Lyria 3 Pro');
  });

  it('refuses a duration: the length goes in the prompt', async () => {
    const outcome = await run('model.select', {
      target: { mode: 'chat', model: 'current' },
      options: { duration: '30s' },
    });
    expect(errorCode(outcome)).toBe('bad-request');
    expect(state.instrument).toBe('Lyria 3.5');
  });

  it('has no tool switches: a requested tool fails, an empty list is a no-op', async () => {
    expect(errorCode(await run('tools.select', { tools: ['instrumental'] }))).toBe('bad-request');
    expect(await run('tools.select', { tools: [] })).toMatchObject({
      ok: true,
      data: { requested: [], active: [], available: [], changed: false },
    });
  });
});
