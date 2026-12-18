// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://gemini.google.com/app" }
import { describe, expect, it, vi } from 'vitest';

import {
  type GeminiTurn,
  GeminiPage,
  dotLabels,
  settle,
  startTimelineOnPage,
  useTimelinePage,
} from './geminiTimelineHarness';

vi.mock('webextension-polyfill', async () =>
  (await import('./geminiTimelineHarness')).polyfillMock(),
);

const FIRST: GeminiTurn = { prompt: 'Plan a trip to Kyoto', serverId: 'aaaaaaaaaaaaaaaa' };
const APPROVAL: GeminiTurn = {
  prompt: 'http://googleusercontent.com/action_card_content/abc123',
  serverId: 'bbbbbbbbbbbbbbbb',
};

describe('Gemini MCP approval presses on the rail', () => {
  useTimelinePage('/app/a');

  it('clears the previous markers when every mounted turn is an approval press', async () => {
    const page = new GeminiPage([FIRST]);
    await startTimelineOnPage();
    await settle(1000);
    expect(dotLabels()).toEqual([FIRST.prompt]);
    page.render([APPROVAL]);
    await settle(500);
    expect(dotLabels()).toEqual([]);
    page.append({ prompt: 'Next question', serverId: 'cccccccccccccccc' });
    await settle(500);
    expect(dotLabels()).toEqual(['Next question']);
  });
});
