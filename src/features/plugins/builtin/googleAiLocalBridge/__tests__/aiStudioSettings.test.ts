// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://aistudio.google.com/prompts/new_chat" }
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { OpName } from '@/features/bridge/protocol';

import { AISTUDIO_BRIDGE_CONFIG } from '../aistudio';
import { mountAiStudioChat } from './aiStudioFixture';
import { type SiteHarness, createSiteHarness, errorCode, untilSettled } from './siteHarness';

vi.mock('@/core/utils/userEvent', () => ({ isUserEvent: vi.fn(() => false) }));

let bridge: SiteHarness;

beforeEach(() => {
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
  });
  Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
  bridge = createSiteHarness(AISTUDIO_BRIDGE_CONFIG);
});

afterEach(() => {
  const running = bridge?.runtime.runningTaskId;
  if (running) bridge.runtime.abort(running);
  vi.restoreAllMocks();
  vi.useRealTimers();
});

async function run(op: OpName, params: unknown) {
  bridge.start(op, params);
  await untilSettled(() => Boolean(bridge.outcome()));
  return bridge.outcome();
}

const switchOn = (label: string) =>
  document.querySelector(`[role="switch"][aria-label="${label}"]`)?.getAttribute('aria-checked');
const selectValue = (label: string) =>
  document.querySelector(`mat-select[aria-label="${label}"] .mat-mdc-select-min-line`)?.textContent;

describe('AI Studio conversation.ready', () => {
  it('is ready on a signed-in new chat and reports the model', async () => {
    mountAiStudioChat();
    expect(await run('conversation.ready', {})).toMatchObject({
      ok: true,
      data: {
        loggedIn: true,
        mode: 'chat',
        conversationId: null,
        evidence: { model: 'gemini-4-neon' },
      },
    });
  });

  it('fails login-required when signed out and account-blocked behind a paywall', async () => {
    mountAiStudioChat({ signedIn: false });
    expect(errorCode(await run('conversation.ready', {}))).toBe('login-required');
    mountAiStudioChat({ gate: 'Add billing to continue' });
    expect(errorCode(await run('conversation.ready', {}))).toBe('account-blocked');
  });

  it('refuses a temporary chat and another mode', async () => {
    mountAiStudioChat();
    expect(errorCode(await run('conversation.ready', { tempChat: true }))).toBe('mode-unavailable');
    expect(errorCode(await run('conversation.ready', { ensureMode: 'task' }))).toBe(
      'mode-unavailable',
    );
  });
});

describe('AI Studio model.select', () => {
  it('inspects the model card and the thinking level without opening anything', async () => {
    mountAiStudioChat();
    expect(await run('model.inspect', {})).toMatchObject({
      ok: true,
      data: { triggerText: 'Gemini 4 Neon · gemini-4-neon', triggerEffortAttr: 'High' },
    });
  });

  it('sets the thinking level and system instructions', async () => {
    const page = mountAiStudioChat();
    const outcome = await run('model.select', {
      target: { mode: 'chat', model: 'gemini-4-neon', thinking: 'extra-high' },
      options: { systemInstruction: 'Answer in one line.' },
    });
    expect(outcome).toMatchObject({
      ok: true,
      data: {
        changed: true,
        observed: { modelId: 'gemini-4-neon' },
        evidence: { changes: ['thinking', 'systemInstruction'] },
      },
    });
    expect(selectValue('Thinking Level')).toBe('Extra High');
    expect(page.systemInstruction.text).toBe('Answer in one line.');
    expect(document.querySelector('mat-dialog-container')).toBeNull();
    expect(document.querySelector('.cdk-overlay-container')).toBeNull();
  });

  it("sets an image model's aspect ratio, resolution, output format and background", async () => {
    mountAiStudioChat({ kind: 'image' });
    const outcome = await run('model.select', {
      target: { mode: 'chat', model: 'current' },
      options: {
        aspectRatio: '16:9',
        resolution: '1K',
        outputFormat: 'images-only',
        background: 'transparent',
      },
    });
    expect(outcome).toMatchObject({ ok: true, data: { changed: true } });
    expect(selectValue('Aspect ratio')).toBe('16:9');
    expect(selectValue('Resolution')).toBe('1K');
    expect(document.querySelector('button[data-value="3"]')?.getAttribute('aria-checked')).toBe(
      'true',
    );
    expect(
      document.querySelector('button[data-value="transparent"]')?.getAttribute('aria-checked'),
    ).toBe('true');
  });

  it('sets a video duration and resolution, and refuses one out of range', async () => {
    mountAiStudioChat({ kind: 'video' });
    expect(
      await run('model.select', {
        target: { mode: 'chat', model: 'current' },
        options: { duration: '4', resolution: '720p' },
      }),
    ).toMatchObject({ ok: true, data: { changed: true } });
    expect(document.querySelector<HTMLInputElement>('input[role="spinbutton"]')?.value).toBe('4');
    expect(selectValue('Video Resolution')).toBe('720p');
    const tooLong = await run('model.select', {
      target: { mode: 'chat', model: 'current' },
      options: { duration: '30' },
    });
    expect(errorCode(tooLong)).toBe('bad-request');
  });

  it('fails bad-request on a setting the model does not show, or an option it lacks', async () => {
    mountAiStudioChat({ kind: 'video' });
    const si = await run('model.select', {
      target: { mode: 'chat', model: 'current' },
      options: { systemInstruction: 'x' },
    });
    expect(errorCode(si)).toBe('bad-request');
    mountAiStudioChat({ kind: 'text' });
    for (const options of [{ background: 'opaque' }, { count: 2 }, { aspectRatio: '1:1' }]) {
      expect(
        errorCode(
          await run('model.select', { target: { mode: 'chat', model: 'current' }, options }),
        ),
      ).toBe('bad-request');
    }
    mountAiStudioChat({ kind: 'image' });
    const odd = await run('model.select', {
      target: { mode: 'chat', model: 'current' },
      options: { aspectRatio: '7:5' },
    });
    expect(odd).toMatchObject({
      ok: false,
      error: { code: 'bad-request', details: { available: expect.arrayContaining(['16:9']) } },
    });
    expect(document.querySelector('.cdk-overlay-container')).toBeNull();
  });

  it('switches the model through the picker, refusing unknown and paid ids', async () => {
    mountAiStudioChat();
    expect(
      await run('model.select', { target: { mode: 'chat', model: 'gemini-4-hydrogen' } }),
    ).toMatchObject({
      ok: true,
      data: {
        changed: true,
        observed: { modelId: 'gemini-4-hydrogen', modelLabel: 'Gemini 4 Hydrogen' },
      },
    });
    expect(
      errorCode(await run('model.select', { target: { mode: 'chat', model: 'nope-1' } })),
    ).toBe('model-not-found');
    expect(
      errorCode(await run('model.select', { target: { mode: 'chat', model: 'genie-4' } })),
    ).toBe('account-blocked');
    expect(document.querySelector('ms-model-carousel')).toBeNull();
  });
});

describe('AI Studio tools.select', () => {
  it('turns Search grounding off with exclusive, then Function calling can go on', async () => {
    mountAiStudioChat();
    expect(await run('tools.select', { tools: [], exclusive: true })).toMatchObject({
      ok: true,
      data: {
        active: [],
        changed: true,
        available: [
          'structured-outputs',
          'code-execution',
          'function-calling',
          'search',
          'url-context',
        ],
      },
    });
    expect(switchOn('Grounding with Google Search')).toBe('false');
    expect(await run('tools.select', { tools: ['function-calling', 'url-context'] })).toMatchObject(
      {
        ok: true,
        data: { active: ['function-calling', 'url-context'] },
      },
    );
  });

  it('keeps Search on without exclusive and refuses a blocked or missing tool', async () => {
    mountAiStudioChat();
    expect(await run('tools.select', { tools: ['code-execution'] })).toMatchObject({
      ok: true,
      data: { active: ['code-execution', 'search'] },
    });
    expect(errorCode(await run('tools.select', { tools: ['function-calling'] }))).toBe(
      'bad-request',
    );
    expect(errorCode(await run('tools.select', { tools: ['image-search'] }))).toBe('bad-request');
    mountAiStudioChat({ kind: 'image' });
    expect(await run('tools.select', { tools: ['image-search'], exclusive: true })).toMatchObject({
      ok: true,
      data: { active: ['image-search'] },
    });
  });
});
