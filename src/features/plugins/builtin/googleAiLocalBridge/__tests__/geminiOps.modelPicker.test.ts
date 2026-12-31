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

describe('Gemini bridge model.select: thinking-level submenu rows (#1263)', () => {
  it('selects 高 from gem-menu-item[role="menuitem"] submenu rows, not radio items', async () => {
    const page = mountGeminiPage({ activeModel: '4 Neon', activeThinking: '中' });
    let picked = '';
    // Reshape the fixture's inline radio levels into the reporter's zh-CN
    // shape: a 思考等级 submenu opener in the model menu, and a separate
    // overlay pane whose 低/中/高 rows are plain gem-menu-item[role="menuitem"]
    // with the current level marked by a `selected` class, no aria-checked.
    page.modelTrigger.addEventListener('click', () => {
      const menu = page.overlay.querySelector('[role="menu"]');
      if (!menu || menu.querySelector('[value="thinking_level"]')) return;
      menu.querySelector('gem-menu-item:not([data-test-id])')?.parentElement?.remove();
      const opener = document.createElement('gem-menu-item');
      opener.setAttribute('role', 'menuitem');
      opener.setAttribute('value', 'thinking_level');
      opener.setAttribute('aria-haspopup', 'true');
      opener.setAttribute('aria-expanded', 'false');
      opener.setAttribute('aria-controls', 'thinking-menu');
      opener.innerHTML =
        '<gem-menu-item-content><div class="label-container">' +
        '<span class="label">思考等级</span><span class="sublabel">中</span>' +
        '</div></gem-menu-item-content>';
      opener.addEventListener('click', () => {
        if (document.getElementById('thinking-menu')) return;
        opener.setAttribute('aria-expanded', 'true');
        const pane = document.createElement('div');
        pane.className = 'cdk-overlay-pane';
        const submenu = document.createElement('div');
        submenu.id = 'thinking-menu';
        submenu.setAttribute('role', 'menu');
        for (const level of ['低', '中', '高']) {
          const row = document.createElement('gem-menu-item');
          row.setAttribute('role', 'menuitem');
          if (level === '中') row.classList.add('selected');
          row.innerHTML =
            '<gem-menu-item-content><div class="label-container">' +
            `<span class="label">${level}</span>` +
            '</div></gem-menu-item-content>';
          row.addEventListener('click', () => {
            picked = level;
            for (const sibling of submenu.querySelectorAll('gem-menu-item')) {
              sibling.classList.toggle('selected', sibling === row);
            }
          });
          submenu.appendChild(row);
        }
        pane.appendChild(submenu);
        page.overlay.appendChild(pane);
      });
      menu.appendChild(opener);
    });

    bridge = createGeminiHarness();
    bridge.start('model.select', {
      target: { mode: 'chat', model: '4 Neon', thinking: 'high' },
      capturePrevious: true,
    });
    await vi.advanceTimersByTimeAsync(2_000);

    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: {
        changed: true,
        observed: {
          modelId: 'bard-mode-option-4-neon',
          modelLabel: '4 Neon',
          effortIndex: 2,
          effortMax: 2,
        },
      },
    });
    expect(picked).toBe('高');
    expect(page.overlay.querySelector('[role="menu"]')).toBeNull();
  });
});
