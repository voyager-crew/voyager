// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://gemini.google.com/app" }
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { installGeminiSelectorPatch } from '@/pages/content/__tests__/geminiOnlineSelectorFixture';

import { type GeminiHarness, createGeminiHarness, errorCode } from './geminiHarness';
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

describe('Gemini bridge ops: conversation.ready, model, tools, projects', () => {
  it('model.inspect reads trigger without opening the menu', async () => {
    const page = mountGeminiPage({ activeModel: '4 Hydrogen' });
    bridge = createGeminiHarness();
    bridge.start('model.inspect', {});
    await vi.advanceTimersByTimeAsync(100);
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: { triggerText: '4 Hydrogen', triggerExpanded: false, mode: 'chat' },
    });
    expect(page.events().clicks).toBe(0);
  });

  it('model.select switches model + thinking level, captures previous, and closes menu', async () => {
    const page = mountGeminiPage({ activeModel: '4 Carbon', activeThinking: '高' });
    bridge = createGeminiHarness();
    bridge.start('model.select', {
      target: { mode: 'chat', model: '4 Neon', thinking: 'medium' },
      capturePrevious: true,
    });
    await vi.advanceTimersByTimeAsync(1_000);
    const outcome = bridge.outcome();
    expect(outcome).toMatchObject({
      ok: true,
      data: {
        changed: true,
        previous: { modelId: 'bard-mode-option-4-carbon', modelLabel: '4 Carbon', effortIndex: 2 },
        observed: { modelId: 'bard-mode-option-4-neon', modelLabel: '4 Neon', effortIndex: 1 },
      },
    });
    expect(page.overlay.querySelector('[role="menu"]')).toBeNull();
  });

  it('ignores a pre-existing unrelated visible remote Canvas menu when selecting the model', async () => {
    const page = mountGeminiPage({ activeModel: '4 Carbon' });
    const foreign = document.createElement('div');
    foreign.id = 'foreign-menu';
    foreign.setAttribute('role', 'menu');
    foreign.innerHTML =
      '<div role="menuitemradio" data-test-id="bard-mode-option-4-neon">4 Neon</div>';
    document.body.prepend(foreign);
    const click = vi.fn();
    foreign.firstElementChild!.addEventListener('click', click);
    const retire = await installGeminiSelectorPatch({ 'canvasEntry.menus': ['#foreign-menu'] });
    try {
      bridge = createGeminiHarness();
      bridge.start('model.select', { target: { mode: 'chat', model: '4 Neon' } });
      await vi.advanceTimersByTimeAsync(1_000);
      expect(bridge.outcome()).toMatchObject({
        ok: true,
        data: { observed: { modelLabel: '4 Neon' } },
      });
      expect(click).not.toHaveBeenCalled();
      expect(page.modelTrigger.textContent).toBe('4 Neon');
    } finally {
      retire();
    }
  });

  it('model.select supports model: "current" to adjust thinking level without failing', async () => {
    const page = mountGeminiPage({ activeModel: '4 Carbon', activeThinking: '高' });
    bridge = createGeminiHarness();
    bridge.start('model.select', {
      target: { mode: 'chat', model: 'current', thinking: 'medium' },
      capturePrevious: true,
    });
    await vi.advanceTimersByTimeAsync(1_000);
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: {
        changed: true,
        previous: { modelId: 'bard-mode-option-4-carbon', modelLabel: '4 Carbon', effortIndex: 2 },
        observed: { modelId: 'bard-mode-option-4-carbon', modelLabel: '4 Carbon', effortIndex: 1 },
      },
    });
    expect(page.overlay.querySelector('[role="menu"]')).toBeNull();
  });

  it('model.select fails with model-not-found for unknown model and closes menu', async () => {
    const page = mountGeminiPage();
    bridge = createGeminiHarness();
    bridge.start('model.select', { target: { mode: 'chat', model: 'NonExistent-99' } });
    await vi.advanceTimersByTimeAsync(1_000);
    expect(errorCode(bridge.outcome())).toBe('model-not-found');
    expect(page.overlay.querySelector('[role="menu"]')).toBeNull();
  });

  it('tools.select toggles top menu tools, expands 更多工具 for deep-research, and supports exclusive', async () => {
    const page = mountGeminiPage();
    bridge = createGeminiHarness();
    bridge.start('tools.select', {
      tools: ['canvas', 'deep-research'],
      exclusive: true,
    });
    await vi.advanceTimersByTimeAsync(2_000);
    const outcome = bridge.outcome();
    expect(outcome).toMatchObject({
      ok: true,
      data: {
        requested: ['canvas', 'deep-research'],
        changed: true,
      },
    });
    if (outcome?.ok) {
      const data = outcome.data as { active: string[]; available: string[] };
      expect(data.active.sort()).toEqual(['canvas', 'deep-research']);
      expect(data.available).toContain('search');
      expect(data.available).toContain('deep-research');
      expect(data.available).toContain('learning');
    }
    expect(page.overlay.querySelector('[role="menu"]')).toBeNull();
  });

  it('project.list reads Gemini notebooks and project.open navigates to notebook chat window', async () => {
    const nb1 = '11111111-2222-3333-4444-555555555555';
    const nb2 = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
    mountGeminiPage({
      notebooks: [
        { id: nb1, name: 'Research Alpha' },
        { id: nb2, name: 'Design Notes' },
      ],
    });
    bridge = createGeminiHarness();

    bridge.start('project.list', { site: 'gemini' });
    await vi.advanceTimersByTimeAsync(200);
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: {
        projects: [
          { projectId: nb1, name: 'Research Alpha' },
          { projectId: nb2, name: 'Design Notes' },
        ],
      },
    });

    bridge.start('project.open', { site: 'gemini', projectId: nb2, view: 'chat' });
    await vi.advanceTimersByTimeAsync(500);
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: {
        projectId: nb2,
        view: 'chat',
        name: 'Design Notes',
      },
    });
    expect(location.pathname).toBe(`/notebook/${nb2}`);
  });

  it('conversation.ready expands collapsed sidebar for tempChat and project.list hydrates/returns empty cleanly', async () => {
    const page = mountGeminiPage({ includeTempChat: false, notebooks: [] });
    const sidebarToggle = document.createElement('button');
    sidebarToggle.setAttribute('aria-label', '打开边栏');
    sidebarToggle.setAttribute('aria-expanded', 'false');
    let tempActivated = false;
    const nbAsync = '22222222-3333-4444-5555-666666666666';
    sidebarToggle.addEventListener('click', () => {
      sidebarToggle.setAttribute('aria-expanded', 'true');
      const tempBtn = document.createElement('button');
      tempBtn.setAttribute('aria-label', '开启临时对话');
      tempBtn.addEventListener('click', () => {
        tempActivated = true;
        tempBtn.setAttribute('aria-pressed', 'true');
      });
      document.body.appendChild(tempBtn);

      const expandNb = document.createElement('button');
      expandNb.setAttribute('aria-label', '展开/收起“笔记本”');
      expandNb.setAttribute('aria-expanded', 'false');
      expandNb.addEventListener('click', () => {
        expandNb.setAttribute('aria-expanded', 'true');
        const link = document.createElement('a');
        link.href = `/notebook/${nbAsync}`;
        link.textContent = 'Hydrated Notebook';
        document.querySelector('project-sidenav-list')!.appendChild(link);
      });
      document.body.appendChild(expandNb);
    });
    document.body.appendChild(sidebarToggle);

    bridge = createGeminiHarness();
    bridge.start('conversation.ready', { tempChat: true });
    await vi.advanceTimersByTimeAsync(1_000);
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: { loggedIn: true, mode: 'chat', evidence: { tempChat: true } },
    });
    expect(tempActivated).toBe(true);

    // project.list expands collapsed notebook section and returns hydrated notebooks
    bridge.start('project.list', { site: 'gemini' });
    await vi.advanceTimersByTimeAsync(1_000);
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: { projects: [{ projectId: nbAsync, name: 'Hydrated Notebook' }] },
    });

    // When no notebooks ever appear, project.list returns [] cleanly after timeout
    page.historyEl.ownerDocument.querySelector('project-sidenav-list')!.innerHTML = '';
    bridge.start('project.list', { site: 'gemini' });
    await vi.advanceTimersByTimeAsync(10_500);
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: { projects: [] },
    });
  });

  it('project.list clicks Notebooks toggle without aria-expanded after 2s when links have not appeared', async () => {
    mountGeminiPage({ notebooks: [] });
    const nbFallback = '33333333-4444-5555-6666-777777777777';
    const toggle = document.createElement('button');
    toggle.setAttribute('aria-label', 'Notebooks');
    let toggleClicks = 0;
    toggle.addEventListener('click', () => {
      toggleClicks += 1;
      const link = document.createElement('a');
      link.href = `/notebook/${nbFallback}`;
      link.textContent = 'Fallback Notebook';
      document.querySelector('project-sidenav-list')!.appendChild(link);
    });
    document.body.appendChild(toggle);

    bridge = createGeminiHarness();
    bridge.start('project.list', { site: 'gemini' });
    await vi.advanceTimersByTimeAsync(1_000);
    expect(toggleClicks).toBe(0);

    await vi.advanceTimersByTimeAsync(1_500);
    expect(toggleClicks).toBe(1);
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: { projects: [{ projectId: nbFallback, name: 'Fallback Notebook' }] },
    });
  });

  it('model.select handles SSR re-click, 0x0 closed submenu + gv-pm-panel exclusion, and 思考等级 submenu', async () => {
    const page = mountGeminiPage({ activeModel: '4 Carbon' });
    vi.spyOn(document.documentElement, 'getBoundingClientRect').mockReturnValue({
      width: 1280,
      height: 720,
      top: 0,
      left: 0,
      right: 1280,
      bottom: 720,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });
    const sizedRect = (): DOMRect =>
      ({
        width: 180,
        height: 36,
        top: 0,
        left: 0,
        right: 180,
        bottom: 36,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect;
    const zeroRect = (): DOMRect =>
      ({
        width: 0,
        height: 0,
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect;

    // Voyager UI menu that must be ignored
    const voyagerMenu = document.createElement('div');
    voyagerMenu.id = 'gv-pm-panel';
    voyagerMenu.innerHTML = `<div role="menu"><div role="menuitemradio" data-test-id="bard-mode-option-fake">Fake</div></div>`;
    voyagerMenu.getBoundingClientRect = sizedRect;
    voyagerMenu.querySelector('[role="menu"]')!.getBoundingClientRect = sizedRect;
    voyagerMenu.querySelector('[role="menuitemradio"]')!.getBoundingClientRect = sizedRect;
    document.body.appendChild(voyagerMenu);

    // Replace trigger with one that ignores first click (SSR hydration) and renders submenu-based 思考等级
    const freshTrigger = page.modelTrigger.cloneNode(true) as HTMLButtonElement;
    page.modelTrigger.replaceWith(freshTrigger);
    freshTrigger.getBoundingClientRect = sizedRect;
    let triggerClicks = 0;
    let selectedThinking = '高 超级详尽';
    freshTrigger.addEventListener('click', () => {
      triggerClicks += 1;
      if (triggerClicks === 1) return; // Simulate SSR pre-hydration missed click
      freshTrigger.setAttribute('aria-expanded', 'true');
      page.overlay.innerHTML = '';
      const menu = document.createElement('gem-popover-menu');
      menu.setAttribute('role', 'menu');
      menu.getBoundingClientRect = sizedRect;

      const modelOpt = document.createElement('gem-menu-item');
      modelOpt.setAttribute('role', 'menuitemradio');
      modelOpt.setAttribute('data-test-id', 'bard-mode-option-4-hydrogen');
      modelOpt.setAttribute('aria-checked', 'false');
      modelOpt.textContent = '4 Hydrogen';
      modelOpt.getBoundingClientRect = sizedRect;
      modelOpt.addEventListener('click', () => {
        modelOpt.setAttribute('aria-checked', 'true');
        freshTrigger.textContent = '4 Hydrogen';
      });
      menu.appendChild(modelOpt);

      // Closed 0x0 thinking submenu in DOM before opening 思考等级
      const closedSubmenu = document.createElement('gem-menu');
      closedSubmenu.setAttribute('role', 'menu');
      closedSubmenu.getBoundingClientRect = zeroRect;
      const hiddenRadio = document.createElement('gem-menu-item');
      hiddenRadio.setAttribute('role', 'menuitemradio');
      hiddenRadio.textContent = '低 快速、高效';
      hiddenRadio.getBoundingClientRect = zeroRect;
      closedSubmenu.appendChild(hiddenRadio);
      menu.appendChild(closedSubmenu);

      // Submenu trigger: 思考等级
      const subTrigger = document.createElement('gem-menu-item');
      subTrigger.setAttribute('role', 'menuitem');
      subTrigger.getBoundingClientRect = sizedRect;
      const subBtn = document.createElement('button');
      subBtn.textContent = '思考等级';
      subBtn.getBoundingClientRect = sizedRect;
      subBtn.addEventListener('click', () => {
        const subPane = document.createElement('gem-menu');
        subPane.setAttribute('role', 'menu');
        subPane.getBoundingClientRect = sizedRect;
        for (const label of ['低 快速、高效', '中 深度适中', '高 超级详尽']) {
          const item = document.createElement('gem-menu-item');
          item.setAttribute('role', 'menuitemradio');
          item.setAttribute('aria-checked', String(label === selectedThinking));
          item.textContent = label;
          item.getBoundingClientRect = sizedRect;
          item.addEventListener('click', () => {
            selectedThinking = label;
            for (const sib of subPane.querySelectorAll('gem-menu-item')) {
              sib.setAttribute('aria-checked', String(sib === item));
            }
          });
          subPane.appendChild(item);
        }
        page.overlay.appendChild(subPane);
      });
      subTrigger.appendChild(subBtn);
      menu.appendChild(subTrigger);

      page.overlay.appendChild(menu);
    });

    bridge = createGeminiHarness();
    bridge.start('model.select', {
      target: { mode: 'chat', model: '4 Hydrogen', thinking: 'low' },
    });
    await vi.advanceTimersByTimeAsync(3_000);

    expect(triggerClicks).toBeGreaterThanOrEqual(2);
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: {
        changed: true,
        observed: {
          modelId: 'bard-mode-option-4-hydrogen',
          modelLabel: '4 Hydrogen',
          effortIndex: 0,
          effortMax: 2,
        },
      },
    });
    expect(selectedThinking).toBe('低 快速、高效');
  });

  it('model.select re-queries replaced SSR trigger, supports aria-controls + gem-menu[role="menu"], and returns diagnostics on failure', async () => {
    const page = mountGeminiPage({ activeModel: '4 Carbon' });
    const switcher = page.modelTrigger.parentElement!;

    // Simulate SSR trigger detached/replaced during Angular hydration + aria-controls menu outside standard container
    const ssrTrigger = page.modelTrigger.cloneNode(true) as HTMLButtonElement;
    page.modelTrigger.replaceWith(ssrTrigger);

    ssrTrigger.addEventListener('click', () => {
      // SSR button gets detached, then replaced 350ms later by hydrated button
      ssrTrigger.remove();
      setTimeout(() => {
        const hydrated = document.createElement('button');
        hydrated.setAttribute('data-test-id', 'bard-mode-menu-button');
        hydrated.setAttribute('aria-expanded', 'false');
        hydrated.setAttribute('aria-controls', 'custom-gemini-menu');
        hydrated.textContent = '4 Carbon';
        hydrated.addEventListener('click', () => {
          hydrated.setAttribute('aria-expanded', 'true');
          const controlled = document.createElement('div');
          controlled.id = 'custom-gemini-menu';
          const menu = document.createElement('gem-menu');
          menu.setAttribute('role', 'menu');
          const opt = document.createElement('gem-menu-item');
          opt.setAttribute('role', 'menuitemradio');
          opt.setAttribute('data-test-id', 'bard-mode-option-4-neon');
          opt.setAttribute('aria-checked', 'false');
          opt.textContent = '4 Neon';
          opt.addEventListener('click', () => {
            opt.setAttribute('aria-checked', 'true');
            hydrated.textContent = '4 Neon';
          });
          menu.appendChild(opt);
          controlled.appendChild(menu);
          page.overlay.appendChild(controlled);
        });
        switcher.appendChild(hydrated);
      }, 350);
    });

    bridge = createGeminiHarness();
    bridge.start('model.select', { target: { mode: 'chat', model: '4 Neon' } });
    await vi.advanceTimersByTimeAsync(2_000);
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: {
        changed: true,
        observed: { modelId: 'bard-mode-option-4-neon', modelLabel: '4 Neon' },
        evidence: { triggerText: '4 Neon' },
      },
    });

    // Verify menu-not-found includes diagnostic details
    const brokenPage = mountGeminiPage({ activeModel: '4 Carbon' });
    const deadTrigger = brokenPage.modelTrigger.cloneNode(true) as HTMLButtonElement;
    deadTrigger.setAttribute('aria-controls', 'missing-menu-id');
    brokenPage.modelTrigger.replaceWith(deadTrigger);

    bridge = createGeminiHarness();
    bridge.start('model.select', { target: { mode: 'chat', model: '4 Neon' } });
    await vi.advanceTimersByTimeAsync(11_000);
    expect(bridge.outcome()).toMatchObject({
      ok: false,
      error: {
        code: 'menu-not-found',
        details: {
          triggerConnected: true,
          expanded: 'false',
          controls: 'missing-menu-id',
          menuCount: 0,
          rawRadioCount: 0,
        },
      },
    });
  });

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
  });
});
