// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://flow.google.com/" }
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FLOW_BRIDGE_CONFIG } from '../flow';
import { type SiteHarness, createSiteHarness, untilSettled } from './siteHarness';

vi.mock('@/core/utils/userEvent', () => ({ isUserEvent: vi.fn(() => false) }));
vi.mock('webextension-polyfill', () => ({
  default: { runtime: { sendMessage: vi.fn(async () => undefined) } },
}));

let bridge: SiteHarness;

beforeEach(() => {
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
  });
  Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
});

afterEach(() => {
  const running = bridge?.runtime.runningTaskId;
  if (running) bridge.runtime.abort(running);
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('Google Flow nested dropdowns, Voyager UI exclusion, and async project.list', () => {
  it('model.select skips top-bar settings & gv-pm-panel, strips icons, and drives nested dropdowns', async () => {
    const proj1 = '11111111-2222-3333-4444-555555555555';
    history.replaceState(null, '', `/project/${proj1}`);
    let topBarClicks = 0;
    let activeMedia = '图片';
    let activeModel = '🍌 Nano Banana 2.1';
    let activeRatio = '16:9';
    let activeCount = 'x1';

    document.body.innerHTML = `
      <header>
        <button type="button" aria-label="设置"><mat-icon>settings_2</mat-icon></button>
      </header>
      <div id="gv-pm-panel" role="dialog"><button type="button">Fake Prompt</button></div>
      <flow-composer>
        <textarea aria-label="您希望创作什么？"></textarea>
        <button type="button" aria-label="设置触发器"><mat-icon>crop_16_9</mat-icon><span>${activeModel}</span></button>
      </flow-composer>
      <div class="cdk-overlay-container"></div>
    `;

    document.querySelector('button[aria-label="设置"]')!.addEventListener('click', () => {
      topBarClicks += 1;
    });

    const overlay = document.querySelector('.cdk-overlay-container')!;
    const trigger = document.querySelector<HTMLButtonElement>('button[aria-label="设置触发器"]')!;
    let modelBtnClicks = 0;
    let ratioBtnClicks = 0;

    const renderPopover = () => {
      overlay.innerHTML = '';
      const pane = document.createElement('div');
      pane.className = 'cdk-overlay-pane';
      pane.setAttribute('role', 'dialog');
      pane.innerHTML = `
        <button type="button" role="tab" aria-selected="${activeMedia === '图片'}"><mat-icon>image</mat-icon>图片</button>
        <button type="button" role="tab" aria-selected="${activeMedia === '视频'}"><mat-icon>videocam</mat-icon>视频</button>
        <button type="button" aria-label="选择模型" aria-haspopup="menu"><span>${activeModel}</span> <mat-icon>arrow_drop_down</mat-icon></button>
        <button type="button" aria-label="宽高比" aria-haspopup="menu"><span>${activeRatio}</span> <mat-icon>arrow_drop_down</mat-icon></button>
        <button type="button" role="radio" aria-checked="${activeCount === 'x1'}">x1</button>
        <button type="button" role="radio" aria-checked="${activeCount === 'x2'}">x2</button>
      `;
      for (const tab of pane.querySelectorAll('[role="tab"]')) {
        tab.addEventListener('click', () => {
          activeMedia = tab.textContent?.includes('视频') ? '视频' : '图片';
          tab.setAttribute('aria-selected', 'true');
        });
      }
      for (const radio of pane.querySelectorAll('[role="radio"]')) {
        radio.addEventListener('click', () => {
          activeCount = radio.textContent ?? 'x1';
          radio.setAttribute('aria-checked', 'true');
        });
      }

      const modelBtn = pane.querySelector<HTMLButtonElement>('button[aria-label="选择模型"]')!;
      modelBtn.addEventListener('click', () => {
        modelBtnClicks += 1;
        const subPane = document.createElement('div');
        subPane.className = 'cdk-overlay-pane';
        subPane.setAttribute('role', 'menu');
        for (const label of ['🍌 Nano Banana 2.1', 'Veo 3.1 - Lite']) {
          const opt = document.createElement('button');
          opt.setAttribute('role', 'menuitemradio');
          opt.setAttribute('aria-checked', String(label === activeModel));
          opt.textContent = label;
          opt.addEventListener('click', () => {
            activeModel = label;
            trigger.innerHTML = `<mat-icon>crop_16_9</mat-icon><span>${label}</span>`;
            modelBtn.innerHTML = `<span>${label}</span> <mat-icon>arrow_drop_down</mat-icon>`;
            subPane.remove();
          });
          subPane.appendChild(opt);
        }
        overlay.appendChild(subPane);
      });

      const ratioBtn = pane.querySelector<HTMLButtonElement>('button[aria-label="宽高比"]')!;
      ratioBtn.addEventListener('click', () => {
        ratioBtnClicks += 1;
        const subPane = document.createElement('div');
        subPane.className = 'cdk-overlay-pane';
        subPane.setAttribute('role', 'menu');
        for (const ratio of ['16:9', '9:16', '1:1']) {
          const opt = document.createElement('button');
          opt.setAttribute('role', 'option');
          opt.setAttribute('aria-selected', String(ratio === activeRatio));
          opt.textContent = ratio;
          opt.addEventListener('click', () => {
            activeRatio = ratio;
            ratioBtn.innerHTML = `<span>${ratio}</span> <mat-icon>arrow_drop_down</mat-icon>`;
            subPane.remove();
          });
          subPane.appendChild(opt);
        }
        overlay.appendChild(subPane);
      });

      overlay.appendChild(pane);
    };

    trigger.addEventListener('click', () => {
      if (overlay.querySelector('[role="dialog"]')) overlay.innerHTML = '';
      else renderPopover();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') overlay.innerHTML = '';
    });

    bridge = createSiteHarness(FLOW_BRIDGE_CONFIG);

    // 1. Selecting already-active model & ratio via nested buttons avoids redundant clicks
    bridge.start('model.select', {
      target: { mode: 'chat', model: 'nano-banana-2.1' },
      options: { mediaMode: 'image', aspectRatio: '16:9', count: 1 },
    });
    await untilSettled(() => Boolean(bridge.outcome()));
    expect(topBarClicks).toBe(0);
    expect(modelBtnClicks).toBe(0);
    expect(ratioBtnClicks).toBe(0);
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: { changed: false, observed: { modelLabel: '🍌 Nano Banana 2.1' } },
    });

    // 2. Switching mediaMode, hyphenated model query, aspectRatio, and count opens nested dropdowns cleanly
    bridge.start('model.select', {
      target: { mode: 'chat', model: 'veo-3.1-lite' },
      options: { mediaMode: 'video', aspectRatio: '9:16', count: 2 },
    });
    await untilSettled(() => Boolean(bridge.outcome()));
    expect(topBarClicks).toBe(0);
    expect(modelBtnClicks).toBe(1);
    expect(ratioBtnClicks).toBe(1);
    expect(activeMedia).toBe('视频');
    expect(activeModel).toBe('Veo 3.1 - Lite');
    expect(activeRatio).toBe('9:16');
    expect(activeCount).toBe('x2');
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: { changed: true, observed: { modelLabel: 'Veo 3.1 - Lite' } },
    });
  });

  it('project.list waits for async hydration, ignores generic Open project labels, strips card buttons, and returns [] on timeout', async () => {
    const projId = '33333333-4444-5555-6666-777777777777';
    const projIdEn = '44444444-5555-6666-7777-888888888888';
    document.body.innerHTML = `<flow-projects-page><flow-projects-grid></flow-projects-grid></flow-projects-page>`;
    history.replaceState(null, '', '/');
    bridge = createSiteHarness(FLOW_BRIDGE_CONFIG);

    setTimeout(() => {
      const grid = document.querySelector('flow-projects-grid')!;
      const card = document.createElement('div');
      card.className = 'project-card';
      card.innerHTML = `
        <a href="/project/${projId}" aria-label="打开项目"></a>
        <span>12月 07 - 22:19</span>
        <button type="button"><mat-icon>edit</mat-icon>edit</button>
        <button type="button"><mat-icon>delete</mat-icon>delete</button>
      `;
      const cardEn = document.createElement('div');
      cardEn.className = 'project-card';
      cardEn.innerHTML = `
        <a href="/project/${projIdEn}" aria-label="Open project"></a>
        <span>Second Flow Project</span>
      `;
      grid.append(card, cardEn);
    }, 300);

    bridge.start('project.list', { site: 'flow' });
    await vi.advanceTimersByTimeAsync(1_000);
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: {
        projects: [
          { projectId: projId, name: '12月 07 - 22:19' },
          { projectId: projIdEn, name: 'Second Flow Project' },
        ],
      },
    });

    // Empty grid returns [] cleanly after timeout
    document.querySelector('flow-projects-grid')!.innerHTML = '';
    bridge.start('project.list', { site: 'flow' });
    await vi.advanceTimersByTimeAsync(6_500);
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: { projects: [] },
    });
  });

  it('project.create closes the "What\'s new" dialog a new project opens under', async () => {
    const projId = '55555555-6666-7777-8888-999999999999';
    history.replaceState(null, '', '/');
    document.body.innerHTML = `<flow-projects-page><button type="button" aria-label="New project">New project</button></flow-projects-page>`;
    document.querySelector('button')!.addEventListener('click', () => {
      history.pushState(null, '', `/project/${projId}`);
      // The project shell arrives under the changelog; the composer only after it closes.
      document.body.innerHTML = `<div role="dialog"><iframe title="Changelog"></iframe><button type="button">View all changelogs</button><button type="button">Get started</button></div>`;
      const start = [...document.querySelectorAll('button')].find(
        (b) => b.textContent === 'Get started',
      )!;
      start.addEventListener('click', () => {
        document.body.innerHTML = `<h1 class="project-title">Dec 10 - 00:53</h1><flow-composer><textarea aria-label="What do you want to create?"></textarea></flow-composer>`;
      });
    });
    bridge = createSiteHarness(FLOW_BRIDGE_CONFIG);

    bridge.start('project.create', { site: 'flow', name: 'office at dawn' });
    await untilSettled(() => Boolean(bridge.outcome()));
    expect(bridge.outcome()).toMatchObject({ ok: true, data: { projectId: projId } });
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });
  it("project.create and project.list open the redesigned home's Projects tab first", async () => {
    const projId = '66666666-7777-8888-9999-aaaaaaaaaaaa';
    const listedId = '77777777-8888-9999-aaaa-bbbbbbbbbbbb';
    const renderHome = () => {
      history.replaceState(null, '', '/');
      document.body.innerHTML = `<flow-home-page>
        <flow-base-prompt-box><div role="textbox" contenteditable="true" aria-label="Create an ad, short film, moodboard"></div></flow-base-prompt-box>
        <button type="button" role="tab" aria-selected="true">Quick Flows</button>
        <button type="button" role="tab" aria-selected="false">Projects</button>
        <div class="home-tab-panel"><button type="button">Create Video</button></div>
      </flow-home-page>`;
      const tab = [...document.querySelectorAll('[role="tab"]')].find(
        (t) => t.textContent === 'Projects',
      )!;
      tab.addEventListener('click', () => {
        tab.setAttribute('aria-selected', 'true');
        setTimeout(() => {
          document.querySelector('.home-tab-panel')!.innerHTML = `<flow-projects-grid>
            <button type="button" class="projects-grid-new-project-button"><mat-icon>add</mat-icon><span>New project</span></button>
            <flow-project-card><a href="/project/${listedId}" aria-label="Open project"></a><span>Dec 10 - 02:06</span></flow-project-card>
          </flow-projects-grid>`;
          document
            .querySelector('.projects-grid-new-project-button')!
            .addEventListener('click', () => {
              history.pushState(null, '', `/project/${projId}`);
              document.body.innerHTML = `<flow-composer><textarea aria-label="What do you want to create?"></textarea></flow-composer>`;
            });
        }, 200);
      });
    };

    renderHome();
    bridge = createSiteHarness(FLOW_BRIDGE_CONFIG);
    bridge.start('project.list', { site: 'flow' });
    await vi.advanceTimersByTimeAsync(1_000);
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: { projects: [{ projectId: listedId, name: 'Dec 10 - 02:06' }] },
    });

    renderHome();
    bridge.start('project.create', { site: 'flow', name: 'carry shot' });
    await vi.advanceTimersByTimeAsync(2_000);
    expect(bridge.outcome()).toMatchObject({ ok: true, data: { projectId: projId } });
  });
});
