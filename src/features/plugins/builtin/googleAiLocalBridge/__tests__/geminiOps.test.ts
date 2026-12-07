// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://gemini.google.com/app" }
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { type GeminiHarness, createGeminiHarness, errorCode } from './geminiHarness';
import { mountGeminiPage, mountLoggedOutGeminiPage } from './geminiPageFixture';

vi.mock('@/core/utils/userEvent', () => ({ isUserEvent: vi.fn(() => false) }));

let bridge: GeminiHarness;

beforeEach(() => {
  vi.useFakeTimers();
  Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
});

afterEach(() => {
  const running = bridge?.runtime.runningTaskId;
  if (running) bridge.runtime.abort(running);
  vi.useRealTimers();
});

describe('Gemini bridge ops: conversation.ready, model, tools, projects', () => {
  it('conversation.ready detects login-required, tempChat, and chat/task mode switch', async () => {
    mountLoggedOutGeminiPage();
    bridge = createGeminiHarness();
    bridge.start('conversation.ready', { ensureMode: 'chat' });
    await vi.advanceTimersByTimeAsync(100);
    expect(errorCode(bridge.outcome())).toBe('login-required');

    const page = mountGeminiPage({ mode: 'task' });
    bridge = createGeminiHarness();
    bridge.start('conversation.ready', { ensureMode: 'chat', tempChat: true });
    await vi.advanceTimersByTimeAsync(500);
    const outcome = bridge.outcome();
    expect(outcome).toMatchObject({
      ok: true,
      data: {
        loggedIn: true,
        mode: 'chat',
        conversationId: null,
        switchedMode: { from: 'task', to: 'chat' },
        evidence: { tempChat: true },
      },
    });
    expect(page.isTempChatActive()).toBe(true);
  });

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
});
