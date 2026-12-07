// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://flow.google.com/" }
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FLOW_BRIDGE_CONFIG } from '../flow';
import { findFlowComposerField, hasFlowGeneratingBusy } from '../flow/pageReaders';
import { encodeBase64, sha256OfBytes } from '../shared/blobRelay';
import {
  FakeDataTransfer,
  type SiteHarness,
  bindFileInputFiles,
  createSiteHarness,
  errorCode,
  untilSettled,
} from './siteHarness';

vi.mock('@/core/utils/userEvent', () => ({ isUserEvent: vi.fn(() => false) }));
vi.mock('webextension-polyfill', () => ({
  default: { runtime: { sendMessage: vi.fn(async () => undefined) } },
}));

let bridge: SiteHarness;

function mountFlowHomePage(options: { loggedIn?: boolean; changelogSteps?: number } = {}) {
  const proj1 = '11111111-2222-3333-4444-555555555555';
  const proj2 = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
  document.body.innerHTML = '';
  history.replaceState(null, '', '/');

  if (options.loggedIn === false) {
    document.body.innerHTML = `<header><a href="https://accounts.google.com/ServiceLogin" aria-label="Sign in">Sign in</a></header>`;
    return { proj1, proj2 };
  }

  document.body.innerHTML = `
    <header><span class="plan-badge">ULTRA</span><span class="credits">2,400 积分</span></header>
    <flow-projects-page>
      <button type="button" aria-label="新建项目">新建项目</button>
      <flow-projects-grid>
        <a href="/project/${proj1}">Cyberpunk Short</a>
        <a href="/project/${proj2}">Product Launch Reel</a>
      </flow-projects-grid>
    </flow-projects-page>
  `;

  if (options.changelogSteps && options.changelogSteps > 0) {
    let step = 0;
    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    dialog.innerHTML = `<h2>最新资讯</h2><button type="button" class="step-btn">下一步</button>`;
    const btn = dialog.querySelector<HTMLButtonElement>('.step-btn')!;
    btn.addEventListener('click', () => {
      step += 1;
      if (step >= (options.changelogSteps ?? 1)) {
        btn.textContent = '开始使用';
      } else {
        dialog.remove();
      }
      if (step > (options.changelogSteps ?? 1)) dialog.remove();
    });
    document.body.appendChild(dialog);
  }

  const newBtn = document.querySelector<HTMLButtonElement>('button[aria-label="新建项目"]')!;
  newBtn.addEventListener('click', () => {
    history.pushState(null, '', `/project/${proj1}`);
    mountFlowWorkspace(proj1);
  });

  for (const a of document.querySelectorAll<HTMLAnchorElement>('flow-projects-grid a')) {
    a.addEventListener('click', (e) => {
      e.preventDefault();
      const href = a.getAttribute('href')!;
      const id = href.split('/').pop()!;
      history.pushState(null, '', href);
      mountFlowWorkspace(id, a.textContent ?? undefined);
    });
  }

  return { proj1, proj2 };
}

function mountFlowWorkspace(projectId: string, title = 'Cyberpunk Short') {
  history.replaceState(null, '', `/project/${projectId}`);
  document.body.innerHTML = `
    <header><span class="plan-badge">ULTRA</span><span class="credits">2,400 credits</span></header>
    <h1 class="project-title">${title}</h1>
    <main>
      <flow-asset-grid></flow-asset-grid>
    </main>
    <flow-composer>
      <div class="attachments"></div>
      <input type="file" multiple style="display:none" />
      <textarea aria-label="您希望创作什么？" placeholder="您希望创作什么？"></textarea>
      <button type="button" aria-label="Flow 智能体" aria-pressed="false"><mat-icon fonticon="spark_off"></mat-icon>Flow 智能体</button>
      <button type="button" aria-label="设置触发器">Veo 3.1 - Lite</button>
      <a href="/project/${projectId}/tools">Tools</a>
      <button type="button" aria-label="开始生成">开始生成</button>
    </flow-composer>
  `;

  const agentBtn = document.querySelector<HTMLButtonElement>('button[aria-label="Flow 智能体"]')!;
  agentBtn.addEventListener('click', () => {
    const next = agentBtn.getAttribute('aria-pressed') !== 'true';
    agentBtn.setAttribute('aria-pressed', String(next));
    agentBtn.querySelector('mat-icon')!.setAttribute('fonticon', next ? 'spark_on' : 'spark_off');
  });

  const trigger = document.querySelector<HTMLButtonElement>('button[aria-label="设置触发器"]')!;
  let activeMedia = '视频';
  let activeVideoType = '帧';
  let activeModel = 'Veo 3.1 - Lite';
  let activeThinking = '中';
  let activeRatio = '16:9';
  let activeDuration = '8s';
  let activeCount = 'x1';

  trigger.addEventListener('click', () => {
    const existing = document.querySelector('.flow-settings-popover');
    if (existing) {
      existing.remove();
      trigger.setAttribute('aria-expanded', 'false');
      return;
    }
    trigger.setAttribute('aria-expanded', 'true');
    const pop = document.createElement('div');
    pop.className = 'flow-settings-popover';
    pop.setAttribute('role', 'dialog');
    const groups = [
      ['图片', '视频'],
      ['帧', '素材'],
      ['Nano Banana 2.1', 'Omni 1.2 Flash', 'Veo 3.1 - Lite'],
      ['低', '中', '高'],
      ['16:9', '9:16', '1:1'],
      ['4s', '6s', '8s', '15s'],
      ['x1', 'x2', 'x4'],
    ];
    const currentSet = () =>
      new Set([
        activeMedia,
        activeVideoType,
        activeModel,
        activeThinking,
        activeRatio,
        activeDuration,
        activeCount,
      ]);
    const render = () => {
      const sel = currentSet();
      pop.innerHTML = groups
        .flat()
        .map(
          (label) =>
            `<button type="button" role="menuitemradio" aria-checked="${sel.has(label)}">${label}</button>`,
        )
        .join('');
      for (const btn of pop.querySelectorAll('button')) {
        btn.addEventListener('click', () => {
          const t = btn.textContent!;
          if (['图片', '视频'].includes(t)) activeMedia = t;
          else if (['帧', '素材'].includes(t)) activeVideoType = t;
          else if (['Nano Banana 2.1', 'Omni 1.2 Flash', 'Veo 3.1 - Lite'].includes(t)) {
            activeModel = t;
            trigger.textContent = t;
          } else if (['低', '中', '高'].includes(t)) activeThinking = t;
          else if (['16:9', '9:16', '1:1'].includes(t)) activeRatio = t;
          else if (['4s', '6s', '8s', '15s'].includes(t)) activeDuration = t;
          else if (['x1', 'x2', 'x4'].includes(t)) activeCount = t;
          render();
        });
      }
    };
    render();
    document.body.appendChild(pop);
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      document.querySelector('.flow-settings-popover')?.remove();
      trigger.setAttribute('aria-expanded', 'false');
    }
  });

  const fileInput = document.querySelector<HTMLInputElement>('input[type="file"]')!;
  bindFileInputFiles(fileInput);
  fileInput.addEventListener('change', () => {
    const box = document.querySelector('.attachments')!;
    for (const f of Array.from(fileInput.files ?? [])) {
      const chip = document.createElement('div');
      chip.className = 'ingredient-chip';
      chip.textContent = f.name;
      box.appendChild(chip);
    }
  });

  const genBtn = document.querySelector<HTMLButtonElement>('button[aria-label="开始生成"]')!;
  const textarea = document.querySelector<HTMLTextAreaElement>('textarea')!;
  genBtn.addEventListener('click', () => {
    const prompt = textarea.value;
    textarea.value = '';
    const grid = document.querySelector('flow-asset-grid')!;
    const card = document.createElement('flow-asset-card');
    card.innerHTML = `
      <div class="prompt-text">${prompt}</div>
      <div role="progressbar">Generating...</div>
    `;
    grid.appendChild(card);
  });
}

beforeEach(() => {
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
  });
  vi.stubGlobal('DataTransfer', FakeDataTransfer);
  Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
});

afterEach(() => {
  const running = bridge?.runtime.runningTaskId;
  if (running) bridge.runtime.abort(running);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('Google Flow bridge ops', () => {
  it('conversation.ready detects login-required, dismisses changelog, and stays read-only on /', async () => {
    mountFlowHomePage({ loggedIn: false });
    bridge = createSiteHarness(FLOW_BRIDGE_CONFIG);
    bridge.start('conversation.ready', {});
    await vi.advanceTimersByTimeAsync(100);
    expect(errorCode(bridge.outcome())).toBe('login-required');

    mountFlowHomePage({ changelogSteps: 1 });
    bridge = createSiteHarness(FLOW_BRIDGE_CONFIG);
    bridge.start('conversation.ready', {});
    await untilSettled(() => Boolean(bridge.outcome()));
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: {
        loggedIn: true,
        mode: 'chat',
        conversationId: null,
        evidence: { changelogDismissed: true, onHome: true, plan: 'ULTRA' },
      },
    });
    expect(location.pathname).toBe('/');
  });

  it('model.inspect, model.select (with options), and tools.select drive Flow controls', async () => {
    const proj1 = '11111111-2222-3333-4444-555555555555';
    mountFlowWorkspace(proj1);
    bridge = createSiteHarness(FLOW_BRIDGE_CONFIG);

    bridge.start('model.inspect', {});
    await vi.advanceTimersByTimeAsync(100);
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: {
        triggerText: 'Veo 3.1 - Lite',
        triggerEffortAttr: 'agent:off',
        triggerExpanded: false,
      },
    });

    bridge.start('model.select', {
      target: { mode: 'chat', model: 'Nano Banana 2.1', thinking: 'high' },
      capturePrevious: true,
      options: {
        agentMode: true,
        mediaMode: 'image',
        aspectRatio: '9:16',
        count: 2,
      },
    });
    await untilSettled(() => Boolean(bridge.outcome()));
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: {
        changed: true,
        previous: { modelLabel: 'Veo 3.1 - Lite', effortIndex: 1 },
        observed: { modelLabel: 'Nano Banana 2.1', effortIndex: 2 },
        evidence: { agentMode: true },
      },
    });
    expect(document.querySelector('.flow-settings-popover')).toBeNull();

    // model: 'current' preserves active model while applying thinking + options
    bridge.start('model.select', {
      target: { mode: 'chat', model: 'current', thinking: 'low' },
      options: { aspectRatio: '1:1', duration: '4s' },
    });
    await untilSettled(() => Boolean(bridge.outcome()));
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: {
        changed: true,
        observed: { modelLabel: 'Nano Banana 2.1', effortIndex: 0 },
      },
    });

    bridge.start('tools.select', { tools: ['agent'], exclusive: true });
    await untilSettled(() => Boolean(bridge.outcome()));
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: { requested: ['agent'], active: ['agent'] },
    });
  });

  it('composer.attach, composer.send, turns.waitReply, turns.read, and files.download complete end-to-end', async () => {
    const proj1 = '11111111-2222-3333-4444-555555555555';
    mountFlowWorkspace(proj1);
    const frameBytes = new TextEncoder().encode('png-frame-bytes');
    const frameSha = await sha256OfBytes(frameBytes);

    bridge = createSiteHarness(FLOW_BRIDGE_CONFIG, (msg) => {
      if (msg.type === 'gv.bridge.blob.read') return { ok: true, base64: encodeBase64(frameBytes) };
      if (msg.type === 'gv.bridge.media.fetch') {
        return {
          ok: true,
          file: {
            name: 'flow-clip.mp4',
            size: 1024,
            sha256: 'b'.repeat(64),
            mime: 'video/mp4',
            blobId: 'srv-flow-1',
          },
        };
      }
      return undefined;
    });

    bridge.start('composer.attach', {
      blobs: [
        {
          blobId: 'b1',
          name: 'ref.png',
          size: frameBytes.length,
          sha256: frameSha,
          mime: 'image/png',
        },
      ],
    });
    await untilSettled(() => Boolean(bridge.outcome()));
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: { attached: [{ name: 'ref.png', method: 'input' }] },
    });

    bridge.start('composer.send', {
      text: 'Neon rain alley camera pan',
      expectAttachments: ['ref.png'],
    });
    await untilSettled(() => Boolean(bridge.outcome()));
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: { conversationId: proj1, userTurnKey: 'flow-batch-0' },
    });

    bridge.start('turns.waitReply', {
      conversationId: proj1,
      afterUserTurnKey: 'flow-batch-0',
      stableMs: 200,
    });
    await vi.advanceTimersByTimeAsync(600);
    expect(bridge.outcome()).toBeUndefined();

    const card = document.querySelector('flow-asset-card')!;
    card.querySelector('[role="progressbar"]')?.remove();
    const video = document.createElement('video');
    video.setAttribute('src', 'https://storage.googleapis.com/flow-out/clip.mp4');
    video.setAttribute('aria-label', 'Neon alley clip');
    card.appendChild(video);

    await vi.advanceTimersByTimeAsync(1_200);
    const waitOutcome = bridge.outcome();
    expect(waitOutcome).toMatchObject({
      ok: true,
      data: { assistantTurnKey: 'flow-gen-0-1', status: 'complete' },
    });

    bridge.start('turns.read', { conversationId: proj1, assistantTurnKey: 'flow-gen-0-1' });
    await untilSettled(() => Boolean(bridge.outcome()));
    const readOutcome = bridge.outcome();
    expect(readOutcome).toMatchObject({
      ok: true,
      data: {
        turnKey: 'flow-gen-0-1',
        files: [
          {
            kind: 'media',
            label: 'Neon alley clip',
            href: 'https://storage.googleapis.com/flow-out/clip.mp4',
            controlRef: 'flow:media:0',
          },
        ],
      },
    });

    bridge.start('files.download', {
      conversationId: proj1,
      assistantTurnKey: 'flow-gen-0-1',
      candidate: {
        kind: 'media',
        label: 'Neon alley clip',
        href: 'https://storage.googleapis.com/flow-out/clip.mp4',
        controlRef: 'flow:media:0',
      },
    });
    await untilSettled(() => Boolean(bridge.outcome()));
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: { blobId: 'srv-flow-1', mime: 'video/mp4', name: 'flow-clip.mp4' },
    });
  });

  it('project.list, project.create, and project.open work across Flow projects', async () => {
    const { proj1, proj2 } = mountFlowHomePage();
    bridge = createSiteHarness(FLOW_BRIDGE_CONFIG);

    bridge.start('project.list', { site: 'flow' });
    await vi.advanceTimersByTimeAsync(100);
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: {
        projects: [
          { projectId: proj1, name: 'Cyberpunk Short' },
          { projectId: proj2, name: 'Product Launch Reel' },
        ],
      },
    });

    bridge.start('project.open', { site: 'flow', projectId: proj2, view: 'chat' });
    await untilSettled(() => Boolean(bridge.outcome()));
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: { projectId: proj2, name: 'Product Launch Reel' },
    });
    expect(location.pathname).toBe(`/project/${proj2}`);

    mountFlowHomePage();
    bridge.start('project.create', { site: 'flow', name: 'My New Film' });
    await untilSettled(() => Boolean(bridge.outcome()));
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: { projectId: proj1 },
    });
  });

  it('composer.send falls back to document-level 开始生成 button outside field.parentElement and nudges throttled input', async () => {
    const proj1 = '11111111-2222-3333-4444-555555555555';
    history.replaceState(null, '', `/project/${proj1}`);
    document.body.innerHTML = `
      <main><flow-asset-grid></flow-asset-grid></main>
      <div class="outer-shell">
        <div class="textarea-wrap">
          <textarea aria-label="您希望创作什么？" placeholder="您希望创作什么？"></textarea>
        </div>
        <div class="actions-bar">
          <button type="button" aria-label="开始生成" disabled><mat-icon>arrow_forward</mat-icon></button>
        </div>
      </div>
      <div id="gv-pm-panel"><button type="button" aria-label="开始生成">Fake</button></div>
    `;

    const field = document.querySelector<HTMLTextAreaElement>('textarea')!;
    const genBtn = document.querySelector<HTMLButtonElement>(
      '.actions-bar button[aria-label="开始生成"]',
    )!;

    let inputNudges = 0;
    field.addEventListener('input', (e) => {
      if (e instanceof InputEvent && e.inputType === 'insertText' && e.data === '') {
        inputNudges += 1;
        setTimeout(() => {
          genBtn.disabled = false;
        }, 4_500);
      }
    });

    genBtn.addEventListener('click', () => {
      field.value = '';
      const card = document.createElement('flow-asset-card');
      card.innerHTML = '<div role="progressbar">Generating...</div>';
      document.querySelector('flow-asset-grid')!.appendChild(card);
    });

    bridge = createSiteHarness(FLOW_BRIDGE_CONFIG);
    bridge.start('composer.send', { text: 'Golden hour forest drone shot' });
    await vi.advanceTimersByTimeAsync(7_000);

    expect(inputNudges).toBe(1);
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: { conversationId: proj1, userTurnKey: 'flow-batch-0' },
    });
  });

  it('findFlowComposerField skips Voyager UI textarea and hasFlowGeneratingBusy detects .loading-percentage', () => {
    const proj1 = '11111111-2222-3333-4444-555555555555';
    history.replaceState(null, '', `/project/${proj1}`);
    document.body.innerHTML = `
      <div id="gv-pm-panel">
        <textarea placeholder="Prompt Manager search"></textarea>
      </div>
      <main>
        <flow-asset-grid>
          <flow-asset-card><div class="loading-percentage">42%</div></flow-asset-card>
        </flow-asset-grid>
      </main>
    `;

    expect(findFlowComposerField()).toBeNull();
    expect(hasFlowGeneratingBusy()).toBe(true);

    const realComposer = document.createElement('textarea');
    realComposer.setAttribute('placeholder', '您希望创作什么？');
    document.body.appendChild(realComposer);
    expect(findFlowComposerField()).toBe(realComposer);
  });
});
