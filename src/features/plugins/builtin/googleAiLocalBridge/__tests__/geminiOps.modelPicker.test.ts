// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://gemini.google.com/app" }
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { installGeminiSelectorPatch } from '@/pages/content/__tests__/geminiOnlineSelectorFixture';

import { type GeminiHarness, createGeminiHarness } from './geminiHarness';
import { mountGeminiPage } from './geminiPageFixture';

vi.mock('@/core/utils/userEvent', () => ({ isUserEvent: vi.fn(() => false) }));

let bridge: GeminiHarness;

beforeEach(() => {
  vi.useFakeTimers();
  Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
});

afterEach(() => {
  const running = bridge?.runtime.runningTaskId;
  if (running) bridge.runtime.abort(running);
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('Gemini bridge model.select: picker trigger identification', () => {
  it('model.select ignores unrelated Settings mat-mdc-menu-trigger and waits for bard-mode-switcher hydration', async () => {
    const page = mountGeminiPage({ activeModel: '4 Carbon' });
    const switcher = page.modelTrigger.parentElement!;
    const realTrigger = page.modelTrigger;
    // Remove real trigger until async hydration completes
    realTrigger.remove();

    // Add Gemini's unrelated "Settings and help" menu trigger that matches generic mat-mdc-menu-trigger
    const settingsBtn = document.createElement('button');
    settingsBtn.className = 'mat-mdc-menu-trigger';
    settingsBtn.setAttribute('aria-haspopup', 'menu');
    settingsBtn.setAttribute('aria-label', 'Settings and help');
    settingsBtn.textContent = 'Settings and help';
    document.body.prepend(settingsBtn);
    const settingsClick = vi.fn();
    settingsBtn.addEventListener('click', settingsClick);

    setTimeout(() => {
      switcher.appendChild(realTrigger);
    }, 350);

    bridge = createGeminiHarness();
    bridge.start('model.select', { target: { mode: 'chat', model: '4 Neon' } });
    await vi.advanceTimersByTimeAsync(2_000);
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: {
        changed: true,
        observed: { modelId: 'bard-mode-option-4-neon', modelLabel: '4 Neon' },
      },
    });
    expect(settingsClick).not.toHaveBeenCalled();
  });

  it('model.select finds the React composer trigger and never opens a localized Tools menu while it hydrates', async () => {
    const page = mountGeminiPage({ activeModel: '4 Carbon' });
    const trigger = page.modelTrigger;
    trigger.closest('bard-mode-switcher')?.remove();
    trigger.setAttribute('aria-haspopup', 'menu');

    // React frontend (#1113): no bard-mode-switcher, the composer docks in [data-chat-composer-dock].
    const dock = document.createElement('div');
    dock.setAttribute('data-chat-composer-dock', '');
    const form = document.createElement('form');
    const tools = document.createElement('button');
    tools.className = 'mat-mdc-menu-trigger';
    tools.setAttribute('aria-haspopup', 'menu');
    tools.textContent = 'Nástroje';
    const toolsClick = vi.fn();
    tools.addEventListener('click', toolsClick);
    form.append(tools);
    dock.append(form);
    document.body.prepend(dock);
    setTimeout(() => form.append(trigger), 350);

    bridge = createGeminiHarness();
    bridge.start('model.select', { target: { mode: 'chat', model: '4 Neon' } });
    await vi.advanceTimersByTimeAsync(2_000);
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: { changed: true, observed: { modelId: 'bard-mode-option-4-neon' } },
    });
    expect(toolsClick).not.toHaveBeenCalled();
  });

  it('model.select does not trust a remote trigger alias without proof that it is the picker', async () => {
    const page = mountGeminiPage({ activeModel: '4 Carbon' });
    const switcher = page.modelTrigger.parentElement!;
    const trigger = page.modelTrigger;
    trigger.remove();
    const tools = document.createElement('button');
    tools.className = 'remote-alias-tools';
    tools.textContent = 'Nástroje';
    const toolsClick = vi.fn();
    tools.addEventListener('click', toolsClick);
    page.inputArea.prepend(tools);
    setTimeout(() => switcher.appendChild(trigger), 350);
    const retire = await installGeminiSelectorPatch({
      'modelPicker.trigger': ['button.remote-alias-tools'],
    });
    try {
      bridge = createGeminiHarness();
      bridge.start('model.select', { target: { mode: 'chat', model: '4 Neon' } });
      await vi.advanceTimersByTimeAsync(2_000);
      expect(bridge.outcome()).toMatchObject({
        ok: true,
        data: { observed: { modelId: 'bard-mode-option-4-neon' } },
      });
      expect(toolsClick).not.toHaveBeenCalled();
    } finally {
      retire();
    }
  });

  it('model.select does not let a remote modelIdItem forge the aria-controls proof', async () => {
    const page = mountGeminiPage({ activeModel: '4 Carbon' });
    const switcher = page.modelTrigger.parentElement!;
    const trigger = page.modelTrigger;
    trigger.remove();
    const menu = document.createElement('div');
    menu.id = 'tools-menu';
    menu.setAttribute('role', 'menu');
    menu.innerHTML = '<div role="menuitemcheckbox">Canvas</div>';
    document.body.append(menu);
    const tools = document.createElement('button');
    tools.className = 'remote-alias-tools';
    tools.setAttribute('aria-controls', 'tools-menu');
    const toolsClick = vi.fn();
    tools.addEventListener('click', toolsClick);
    page.inputArea.prepend(tools);
    setTimeout(() => switcher.appendChild(trigger), 350);
    const retire = await installGeminiSelectorPatch({
      'modelPicker.trigger': ['button.remote-alias-tools'],
      'modelPicker.modelIdItem': ['[role="menuitemcheckbox"]'],
    });
    try {
      bridge = createGeminiHarness();
      bridge.start('model.select', { target: { mode: 'chat', model: '4 Neon' } });
      await vi.advanceTimersByTimeAsync(2_000);
      expect(bridge.outcome()).toMatchObject({ ok: true });
      expect(toolsClick).not.toHaveBeenCalled();
    } finally {
      retire();
    }
  });
});
