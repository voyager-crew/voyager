// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://gemini.google.com/app" }
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { type GeminiHarness, createGeminiHarness, errorCode } from './geminiHarness';
import { mountGeminiPage } from './geminiPageFixture';

vi.mock('@/core/utils/userEvent', () => ({ isUserEvent: vi.fn(() => false) }));

let bridge: GeminiHarness;
let style: HTMLStyleElement;

beforeEach(() => {
  vi.useFakeTimers();
  Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
  style = document.createElement('style');
  style.textContent = '.gv-input-collapsed > * { display: none; }';
  document.head.append(style);
});

afterEach(() => {
  const running = bridge?.runtime.runningTaskId;
  if (running) bridge.runtime.abort(running);
  style.remove();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

/** The class set Input Collapse leaves on its container; expanding removes only the first. */
function collapse(container: HTMLElement, { expands = true } = {}) {
  container.classList.add(
    'gv-input-collapsed',
    'gv-input-collapse-processed',
    'element-to-collapse',
  );
  const expand = vi.fn(() => {
    if (expands) container.classList.remove('gv-input-collapsed');
    // A stuck collapse still touches the page, so every click wakes the wait again.
    else container.dataset.expandAttempts = String(expand.mock.calls.length);
  });
  container.addEventListener('click', (event) => {
    if (event.target === container) expand();
  });
  return expand;
}

describe('Gemini bridge ops on a composer collapsed by Voyager', () => {
  it('model.select expands it and still reads the picker menu', async () => {
    const page = mountGeminiPage({ activeModel: '4 Carbon' });
    const expand = collapse(page.inputArea);
    bridge = createGeminiHarness();
    bridge.start('model.select', { target: { mode: 'chat', model: '4 Neon' } });
    await vi.advanceTimersByTimeAsync(2_000);
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: { observed: { modelId: 'bard-mode-option-4-neon' } },
    });
    expect(expand).toHaveBeenCalledTimes(1);
  });

  it('tools.select expands it and still reads the tools menu', async () => {
    const page = mountGeminiPage();
    const expand = collapse(page.inputArea);
    bridge = createGeminiHarness();
    bridge.start('tools.select', { tools: ['canvas'] });
    await vi.advanceTimersByTimeAsync(2_000);
    expect(bridge.outcome()).toMatchObject({ ok: true, data: { requested: ['canvas'] } });
    expect(expand).toHaveBeenCalledTimes(1);
  });

  it('stops clicking a composer that stays collapsed and fails cleanly', async () => {
    const page = mountGeminiPage({ activeModel: '4 Carbon' });
    const expand = collapse(page.inputArea, { expands: false });
    bridge = createGeminiHarness();
    bridge.start('model.select', { target: { mode: 'chat', model: '4 Neon' } });
    await vi.advanceTimersByTimeAsync(12_000);
    expect(errorCode(bridge.outcome())).toBe('selector-missing');
    expect(expand).toHaveBeenCalledTimes(3);
  });
});
