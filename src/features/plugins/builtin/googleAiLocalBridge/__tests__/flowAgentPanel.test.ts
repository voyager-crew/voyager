// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://flow.google.com/" }
/**
 * A new Flow project (December 2026) opens with the agent's side panel holding
 * the only composer and Flow Agent on, so the composer's "Settings trigger" is
 * missing. model.select with `agentMode: false` closes the panel, turns the agent
 * off, then drives the composer's settings: Image/Video, a model family menu,
 * 360p/720p, and a "Length" slider. The header's own "Settings" stays untouched.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FLOW_BRIDGE_CONFIG } from '../flow';
import { type SiteHarness, createSiteHarness } from './siteHarness';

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

const state = { media: 'Image', model: 'Veo 3.1 - Lite', resolution: '720p', seconds: 8 };
let headerClicks = 0;

function openPopover() {
  const overlay = document.querySelector('.cdk-overlay-container')!;
  const radio = (label: string, on: boolean, extra = '') =>
    `<button type="button" role="radio" aria-checked="${on}">${label}${extra}</button>`;
  overlay.innerHTML = `<div class="cdk-overlay-pane" role="dialog">
    ${radio('Image', state.media === 'Image')}${radio('Video', state.media === 'Video')}
    <button type="button" aria-label="Select model family" aria-haspopup="menu">${state.model} <mat-icon>arrow_drop_down</mat-icon></button>
    ${radio('360p', state.resolution === '360p', '<mat-icon>info</mat-icon>')}${radio('720p', state.resolution === '720p')}
    <div class="duration-slider-header"><span>Length</span><span class="duration-slider-value">${state.seconds} Sec</span></div>
    <mat-slider class="duration-slider"><input type="range" aria-label="Length" min="0" max="12" step="1" value="${state.seconds - 3}"></mat-slider>
  </div>`;
  const pane = overlay.querySelector<HTMLElement>('.cdk-overlay-pane')!;
  for (const btn of pane.querySelectorAll<HTMLElement>('[role="radio"]')) {
    btn.addEventListener('click', () => {
      const text = (btn.firstChild?.textContent ?? '').trim();
      if (/Image|Video/.test(text)) state.media = text;
      else state.resolution = text;
      btn.setAttribute('aria-checked', 'true');
    });
  }
  const slider = pane.querySelector<HTMLInputElement>('input[type="range"]')!;
  slider.addEventListener('input', () => {
    state.seconds = 3 + Number(slider.value);
    pane.querySelector('.duration-slider-value')!.textContent = `${state.seconds} Sec`;
  });
  pane.querySelector('button[aria-haspopup="menu"]')!.addEventListener('click', () => {
    const menu = document.createElement('div');
    menu.className = 'cdk-overlay-pane';
    menu.innerHTML = `<div role="menu"><button role="menuitem">Omni 1.2 Flash</button><button role="menuitem">Veo 3.1 - Lite</button></div>`;
    for (const item of menu.querySelectorAll('[role="menuitem"]')) {
      item.addEventListener('click', () => {
        state.model = item.textContent ?? state.model;
        menu.remove();
      });
    }
    overlay.append(menu);
  });
}

function renderComposer(agentOn: boolean) {
  const slot = document.querySelector('.composer-slot')!;
  slot.innerHTML = `<flow-base-prompt-box>
    <div role="textbox" contenteditable="true" aria-label="What do you want to create?"></div>
    ${agentOn ? '' : '<button type="button" aria-label="Settings trigger">Video · 720p · 8s x2</button>'}
    <button type="button" aria-label="Flow Agent" aria-pressed="${agentOn}"><mat-icon>${agentOn ? 'spark_on' : 'spark_off'}</mat-icon></button>
  </flow-base-prompt-box>`;
  slot
    .querySelector('button[aria-label="Flow Agent"]')!
    .addEventListener('click', () => renderComposer(!agentOn));
  slot
    .querySelector('button[aria-label="Settings trigger"]')
    ?.addEventListener('click', openPopover);
}

function mountNewProject() {
  history.replaceState(null, '', '/project/55555555-6666-7777-8888-999999999999');
  Object.assign(state, { media: 'Image', model: 'Veo 3.1 - Lite', resolution: '720p', seconds: 8 });
  headerClicks = 0;
  document.body.innerHTML = `
    <header><button type="button" aria-label="Settings"><mat-icon>settings_2</mat-icon></button></header>
    <main class="composer-slot"></main>
    <flow-agent-panel>
      <button type="button" aria-label="Agent settings"></button>
      <button type="button" aria-label="Close"><mat-icon>close</mat-icon></button>
      <flow-creative-agent-prompt-box><div role="textbox" contenteditable="true" aria-label="What do you want to create?"></div></flow-creative-agent-prompt-box>
    </flow-agent-panel>
    <div class="cdk-overlay-container"></div>
  `;
  document.querySelector('header button')!.addEventListener('click', () => (headerClicks += 1));
  document
    .querySelector('flow-agent-panel button[aria-label="Close"]')!
    .addEventListener('click', () => {
      document.querySelector('flow-agent-panel')!.remove();
      renderComposer(true);
    });
  bridge = createSiteHarness(FLOW_BRIDGE_CONFIG);
}

async function select(model: string, options: Record<string, unknown>) {
  bridge.start('model.select', {
    site: 'flow',
    target: { mode: 'chat', model },
    options: { agentMode: false, mediaMode: 'video', ...options },
  });
  // A missing option is only known once the menu's wait runs out.
  for (let i = 0; i < 30 && !bridge.outcome(); i += 1) await vi.advanceTimersByTimeAsync(500);
  return bridge.outcome();
}

describe('Google Flow model.select in a new project', () => {
  it('closes the agent panel, turns the agent off, and picks model, resolution and length', async () => {
    mountNewProject();
    expect(await select('Omni 1.2 Flash', { resolution: '360p', duration: '6s' })).toMatchObject({
      ok: true,
    });
    expect(document.querySelector('flow-agent-panel')).toBeNull();
    const agent = document.querySelector('button[aria-label="Flow Agent"]');
    expect(agent?.getAttribute('aria-pressed')).toBe('false');
    expect(state).toEqual({
      media: 'Video',
      model: 'Omni 1.2 Flash',
      resolution: '360p',
      seconds: 6,
    });
    expect(headerClicks).toBe(0);
  });

  it('names the menu models, or the slider range, when asked for one it lacks', async () => {
    mountNewProject();
    expect(await select('Omni Flash 1.2', {})).toMatchObject({
      ok: false,
      error: {
        code: 'model-not-found',
        details: { available: ['Omni 1.2 Flash', 'Veo 3.1 - Lite'] },
      },
    });

    mountNewProject();
    expect(await select('current', { duration: '20s' })).toMatchObject({
      ok: false,
      error: { code: 'bad-request', details: { available: ['3s-15s'] } },
    });
  });
});
