// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://gemini.google.com/app" }
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { getDocNonce } from '../../chatgptLocalBridge/docIdentity';
import { timerDefer } from '../../chatgptLocalBridge/wake';
import { createBlobChunkReader, createBlobWriter } from '../shared/blobRelay';
import { isVisuallyVisible, isVoyagerUiElement } from '../shared/domUtils';
import {
  DETACH_GRACE_MS,
  createGoogleAiBridgeRuntime,
  type SiteBridgeConfig,
} from '../shared/runtime';
import { buttonLabelText, cleanTextWithoutIcons, visibleOptionText } from '../shared/siteHelpers';

function makeConfig(overrides: Partial<SiteBridgeConfig['handlers']> = {}): SiteBridgeConfig {
  return {
    siteLabel: 'Gemini',
    handlers: {
      'model.inspect': async () => ({
        triggerText: '4 Carbon',
        triggerEffortAttr: null,
        triggerExpanded: false,
        mode: 'chat',
      }),
      ...overrides,
    },
  };
}

describe('googleAiLocalBridge shared runtime', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('sends bridge:hello on attach and enforces docNonce, busy, cancelled, and outcome cache', async () => {
    const sent: Record<string, unknown>[] = [];
    let resolveSlow!: () => void;
    const runtime = createGoogleAiBridgeRuntime(
      makeConfig({
        'conversation.ready': async ({ ctx }) => {
          ctx.progress({ phase: 'waiting' });
          await new Promise<void>((resolve) => {
            resolveSlow = resolve;
          });
          return {
            url: location.href,
            conversationId: null,
            loggedIn: true,
            mode: 'chat',
            evidence: {},
          };
        },
      }),
      {
        send: async (msg) => {
          sent.push(msg);
          return undefined;
        },
        listen: false,
        defer: timerDefer,
      },
    );

    expect(
      runtime.handleOpStart(
        {
          taskId: 't0',
          jobId: 'j1',
          op: 'model.inspect',
          opVersion: 1,
          params: {},
          deadlineMs: 5_000,
          issuedAt: Date.now(),
        },
        { docNonce: getDocNonce(), deadline: Date.now() + 5_000 },
      ),
    ).toEqual({ accepted: false, reason: 'not-attached' });

    runtime.attach(null);
    expect(sent[0]).toEqual({ type: 'gv.bridge.hello', docNonce: getDocNonce() });

    expect(
      runtime.handleOpStart(
        {
          taskId: 't-bad',
          jobId: 'j1',
          op: 'model.inspect',
          opVersion: 1,
          params: {},
          deadlineMs: 5_000,
          issuedAt: Date.now(),
        },
        { docNonce: 'wrong-nonce', deadline: Date.now() + 5_000 },
      ),
    ).toEqual({ accepted: false, reason: 'doc-mismatch' });

    const task = {
      taskId: 't1',
      jobId: 'j1',
      op: 'conversation.ready' as const,
      opVersion: 1,
      params: {},
      deadlineMs: 30_000,
      issuedAt: Date.now(),
    };
    const grant = { docNonce: getDocNonce(), deadline: Date.now() + 30_000, leaseId: 'L1' };

    expect(runtime.handleOpStart(task, grant)).toEqual({ accepted: true });
    // Re-sending same running task id is idempotent
    expect(runtime.handleOpStart(task, grant)).toEqual({ accepted: true });
    // Second distinct task is busy
    expect(runtime.handleOpStart({ ...task, taskId: 't2' }, grant)).toEqual({
      accepted: false,
      reason: 'busy',
    });

    expect(runtime.handleLeaseProbe('L1')).toEqual({ stopped: false });
    expect(runtime.handleLeaseProbe('wrong')).toEqual({ stopped: true });

    resolveSlow();
    await vi.advanceTimersByTimeAsync(10);

    const done = sent.find((m) => m.type === 'gv.bridge.op.done' && m.taskId === 't1');
    expect(done).toMatchObject({ outcome: { ok: true, data: { loggedIn: true, mode: 'chat' } } });

    // Replaying completed task id returns cached outcome immediately
    const beforeCount = sent.length;
    expect(runtime.handleOpStart(task, grant)).toEqual({ accepted: true });
    expect(sent.length).toBe(beforeCount + 1);
  });

  it('aborts running task, rejects cancelled taskId, and terminates on detach/lease expiry', async () => {
    const sent: Record<string, unknown>[] = [];
    const runtime = createGoogleAiBridgeRuntime(
      makeConfig({
        'turns.waitReply': async ({ ctx }) => {
          await ctx.sleep(60_000);
          return { assistantTurnKey: 'a1', status: 'complete', elapsedMs: 1, evidence: {} };
        },
        'model.select': async ({ ctx }) => {
          await ctx.sleep(60_000);
          return {
            changed: false,
            observed: { modelId: null, modelLabel: 'x', effortIndex: null, effortMax: null },
            evidence: {},
          };
        },
      }),
      {
        send: async (msg) => {
          sent.push(msg);
          return undefined;
        },
        listen: false,
        defer: timerDefer,
      },
    );
    runtime.attach(null);

    // Cancel before opStart arrives
    runtime.abort('t-pre', 'cli-cancel');
    expect(
      runtime.handleOpStart(
        {
          taskId: 't-pre',
          jobId: 'j1',
          op: 'model.inspect',
          opVersion: 1,
          params: {},
          deadlineMs: 5_000,
          issuedAt: Date.now(),
        },
        { docNonce: getDocNonce(), deadline: Date.now() + 5_000 },
      ),
    ).toEqual({ accepted: false, reason: 'cancelled' });

    // Detach terminates interactive op at once
    runtime.handleOpStart(
      {
        taskId: 't-int',
        jobId: 'j1',
        op: 'model.select',
        opVersion: 1,
        params: { target: { preset: 'auto' } },
        deadlineMs: 20_000,
        issuedAt: Date.now(),
      },
      { docNonce: getDocNonce(), deadline: Date.now() + 20_000, leaseId: 'L-int' },
    );
    runtime.detach();
    await vi.advanceTimersByTimeAsync(10);
    const intDone = sent.find((m) => m.taskId === 't-int' && m.type === 'gv.bridge.op.done');
    expect(intDone).toMatchObject({ outcome: { ok: false, error: { code: 'cancelled' } } });

    // Passive op terminates after DETACH_GRACE_MS
    runtime.attach(null);
    runtime.handleOpStart(
      {
        taskId: 't-pas',
        jobId: 'j1',
        op: 'turns.waitReply',
        opVersion: 1,
        params: { conversationId: 'c1', afterUserTurnKey: 'u1' },
        deadlineMs: 60_000,
        issuedAt: Date.now(),
      },
      { docNonce: getDocNonce(), deadline: Date.now() + 60_000 },
    );
    runtime.detach();
    await vi.advanceTimersByTimeAsync(DETACH_GRACE_MS + 10);
    const pasDone = sent.find((m) => m.taskId === 't-pas' && m.type === 'gv.bridge.op.done');
    expect(pasDone).toMatchObject({
      outcome: { ok: false, error: { code: 'bridge-disabled' } },
    });
  });

  it('surfaces lease expiration on leaseProbe and handles blob relay errors cleanly', async () => {
    const runtime = createGoogleAiBridgeRuntime(
      makeConfig({
        'model.select': async ({ ctx }) => {
          await ctx.sleep(30_000);
          return {
            changed: false,
            observed: { modelId: null, modelLabel: 'x', effortIndex: null, effortMax: null },
            evidence: {},
          };
        },
      }),
      { send: async () => undefined, listen: false, defer: timerDefer },
    );
    runtime.attach(null);
    const now = Date.now();
    runtime.handleOpStart(
      {
        taskId: 't-exp',
        jobId: 'j1',
        op: 'model.select',
        opVersion: 1,
        params: { target: { preset: 'auto' } },
        deadlineMs: 5_000,
        issuedAt: now,
      },
      { docNonce: getDocNonce(), deadline: now + 5_000, leaseId: 'L-exp' },
    );
    expect(runtime.handleLeaseProbe('L-exp')).toEqual({ stopped: false });
    await vi.advanceTimersByTimeAsync(4_500);
    expect(runtime.handleLeaseProbe('L-exp')).toEqual({ stopped: true });

    const reader = createBlobChunkReader(async () => {
      throw new Error('Extension context invalidated.');
    }, 't-blob');
    expect(await reader('b1', 0, 10)).toMatchObject({
      ok: false,
      error: { code: 'extension-reloaded' },
    });

    const writer = createBlobWriter(async () => ({ ok: true, blobId: 'b-out' }), 't-blob');
    expect(
      await writer.create({ name: 'a.png', size: 3, sha256: '0'.repeat(64), mime: 'image/png' }),
    ).toEqual({
      ok: true,
      blobId: 'b-out',
    });
  });

  it('domUtils and siteHelpers filter Voyager UI, 0x0 rects in active layout, and icon ligatures', () => {
    document.body.innerHTML = `
      <div id="gv-pm-panel"><button class="gv-btn">Voyager Panel</button></div>
      <div data-gv-panel="true"><span class="gv-pm-row">Row</span></div>
      <div id="real-host">
        <button id="zero-rect">Hidden</button>
        <button id="sized-rect" aria-label="图片"><mat-icon>image</mat-icon>图片</button>
        <button id="dropdown-btn"><mat-icon>crop_16_9</mat-icon><span>16:9</span><mat-icon>arrow_drop_down</mat-icon></button>
        <button id="nano-btn"><span>🍌 Nano Banana 2.1 </span><gem-icon>arrow_drop_down</gem-icon></button>
      </div>
    `;

    expect(isVoyagerUiElement(document.querySelector('.gv-btn')!)).toBe(true);
    expect(isVoyagerUiElement(document.querySelector('.gv-pm-row')!)).toBe(true);
    expect(isVoyagerUiElement(document.querySelector('#sized-rect')!)).toBe(false);

    const zeroBtn = document.querySelector('#zero-rect')!;
    const sizedBtn = document.querySelector('#sized-rect')!;
    // jsdom 0x0 documentElement keeps isVisuallyVisible permissive
    expect(isVisuallyVisible(zeroBtn)).toBe(true);

    // Active browser layout enforces non-zero bounding rect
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
    vi.spyOn(sizedBtn, 'getBoundingClientRect').mockReturnValue({
      width: 80,
      height: 32,
      top: 0,
      left: 0,
      right: 80,
      bottom: 32,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });
    expect(isVisuallyVisible(zeroBtn)).toBe(false);
    expect(isVisuallyVisible(sizedBtn)).toBe(true);

    expect(cleanTextWithoutIcons(sizedBtn)).toBe('图片');
    expect(buttonLabelText(sizedBtn)).toBe('图片');
    expect(visibleOptionText(sizedBtn)).toBe('图片');
    expect(cleanTextWithoutIcons(document.querySelector('#dropdown-btn')!)).toBe('16:9');
    expect(cleanTextWithoutIcons(document.querySelector('#nano-btn')!)).toBe('🍌 Nano Banana 2.1');
  });

  it('isVoyagerUiElement ignores gv-* classes on <html> and <body> while matching #gv-pm-panel descendants', () => {
    document.documentElement.classList.add('gv-formula-copy-enabled');
    document.body.classList.add('gv-host-active');
    try {
      document.body.innerHTML = `
        <div id="gv-pm-panel"><button id="panel-btn">Panel</button></div>
        <main><button id="gemini-btn">Gemini</button></main>
      `;
      expect(isVoyagerUiElement(document.querySelector('#gemini-btn')!)).toBe(false);
      expect(isVoyagerUiElement(document.querySelector('#panel-btn')!)).toBe(true);
    } finally {
      document.documentElement.classList.remove('gv-formula-copy-enabled');
      document.body.classList.remove('gv-host-active');
    }
  });
});
