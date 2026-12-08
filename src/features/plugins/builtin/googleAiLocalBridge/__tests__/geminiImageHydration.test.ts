// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://gemini.google.com/app" }
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { type GeminiHarness, createGeminiHarness } from './geminiHarness';
import { mountGeminiPage } from './geminiPageFixture';
import { untilSettled } from './siteHarness';

vi.mock('@/core/utils/userEvent', () => ({ isUserEvent: vi.fn(() => false) }));

let bridge: GeminiHarness;

beforeEach(() => {
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
  });
  Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
});

afterEach(() => {
  const running = bridge?.runtime.runningTaskId;
  if (running) bridge.runtime.abort(running);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('Gemini turns.read: generated image hydration', () => {
  it('turns.read waits for delayed image hydration on image-only replies and caps long alt labels', async () => {
    const page = mountGeminiPage({
      route: '/app/conv-img-hydrate',
      turns: [
        {
          id: 'r-img-only',
          userText: 'Draw a cube',
          assistantText: '',
          actions: true,
        },
      ],
    });
    const mr = page.historyEl.querySelector('model-response')!;
    const placeholder = document.createElement('single-image');
    mr.appendChild(placeholder);

    bridge = createGeminiHarness();
    bridge.start('turns.read', { conversationId: 'conv-img-hydrate', latest: true });
    await vi.advanceTimersByTimeAsync(400);
    expect(bridge.outcome()).toBeUndefined();

    setTimeout(() => {
      const img = document.createElement('img');
      img.setAttribute('src', 'blob:https://gemini.google.com/hydrated-cube');
      img.setAttribute('alt', 'Minimalist cobalt cube '.repeat(60));
      placeholder.appendChild(img);
    }, 600);

    await untilSettled(() => Boolean(bridge.outcome()));
    const out = bridge.outcome();
    expect(out).toMatchObject({
      ok: true,
      data: {
        turnKey: 'r-img-only:assistant',
        files: [
          {
            kind: 'media',
            href: 'blob:https://gemini.google.com/hydrated-cube',
            controlRef: 'media:img:0',
          },
        ],
      },
    });
    if (out?.ok) {
      const label = (out.data as { files: { label: string }[] }).files[0].label;
      expect(label.length).toBeLessThanOrEqual(200);
    }
  });

  it('turns.read keeps waiting for an image whose Download button rendered first', async () => {
    const page = mountGeminiPage({
      route: '/app/conv-img-button-first',
      turns: [{ id: 'r-img-btn', userText: 'Draw a cube', assistantText: '', actions: true }],
    });
    const mr = page.historyEl.querySelector('model-response')!;
    const placeholder = document.createElement('single-image');
    placeholder.innerHTML = '<button type="button" aria-label="Download full size image"></button>';
    mr.appendChild(placeholder);

    bridge = createGeminiHarness();
    bridge.start('turns.read', { conversationId: 'conv-img-button-first', latest: true });
    await vi.advanceTimersByTimeAsync(1_000);
    expect(bridge.outcome()).toBeUndefined();

    const img = document.createElement('img');
    img.setAttribute('src', 'blob:https://gemini.google.com/late-cube');
    img.setAttribute('alt', 'Cube');
    placeholder.appendChild(img);

    await untilSettled(() => Boolean(bridge.outcome()));
    expect(bridge.outcome()).toMatchObject({
      ok: true,
      data: {
        files: [
          {
            kind: 'media',
            href: 'blob:https://gemini.google.com/late-cube',
            controlRef: 'media:img:0',
          },
        ],
      },
    });
  });
});
