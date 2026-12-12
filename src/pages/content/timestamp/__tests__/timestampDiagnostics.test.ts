// @vitest-environment-options { "url": "https://gemini.google.com/app/26dfc929fd75fe3d" }
/**
 * The site check's timestamp evidence (#1113). The React fixture keeps the structure and data
 * attributes of the reporter's picks (exchange `article`s in `[data-chat-scrollport]`, the prompt
 * `section[data-test-id="user-query"]`, the reply node with `data-model-response-turn-id`, the
 * Lexical prompt input); the id values are made up, and none may reach the rows.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  collectSiteCheckDiagnostics,
  resetSiteCheckDiagnosticsForTest,
} from '@/core/services/siteCheckDiagnostics';

import { historyTimestampStore } from '../historyTimestamps';
import type { MessageTimestampState } from '../messageTimestampPageService';
import {
  TIMESTAMP_DIAGNOSTICS_NAME,
  detectGeminiInterface,
  markerKind,
  readTimestampDiagnostics,
  startTimestampDiagnostics,
} from '../timestampDiagnostics';

const state = vi.hoisted(() => ({ value: null as MessageTimestampState | null }));
vi.mock('../messageTimestampPageService', () => ({
  readMessageTimestampState: () => state.value,
}));

const REPLY_A = 'r_0123456789abcdef';
const REPLY_B = 'r_fedcba9876543210';
const OPAQUE = 'Zx_secret-turn:42';

function exchange(prompts: number, replyIds: readonly string[], latest = false): string {
  const marker = latest ? ' data-testid="latest-turn-exchange"' : '';
  const sections = Array.from(
    { length: prompts },
    () =>
      `<section data-test-id="user-query" data-ve-uid><div data-testid="user-prompt-bubble"><div data-testid="user-prompt-content"><p>secret prompt</p></div></div></section>`,
  ).join('');
  const replies = replyIds
    .map(
      (id) =>
        `<section data-test-id="model-response" data-turn-status><div data-highlight-to-ask-host data-inline-copy-host data-model-response-turn-id="${id}"><div><p><span>secret reply</span></p></div></div></section>`,
    )
    .join('');
  return `<article><div><div${marker}>${sections}${replies}</div></div></article>`;
}

function mountReact(...exchanges: string[]): void {
  document.body.innerHTML = `<div data-chat-container>
    <div data-chat-scrollport data-id><div role="presentation">${exchanges.join('')}</div></div>
    <div data-chat-composer-dock><form><div role="textbox" data-test-id="prompt-input" data-lexical-editor="true" contenteditable="true"><p><br></p></div></form></div>
  </div>`;
}

function rows(): Record<string, string> {
  const [section] = collectSiteCheckDiagnostics();
  return Object.fromEntries(section.rows.map((row) => [row.key, row.value]));
}

function postStats(payload: unknown): void {
  const event = new MessageEvent('message', {
    data: { source: 'gv-history-observer', type: 'rpc-stats', payload },
    origin: window.location.origin,
  });
  Object.defineProperty(event, 'source', { value: window });
  window.dispatchEvent(event);
}

let stop: (() => void) | null = null;

beforeEach(() => {
  state.value = null;
  vi.spyOn(historyTimestampStore, 'getTurns').mockReturnValue(null);
  vi.spyOn(historyTimestampStore, 'hasTurnIdentityMap').mockReturnValue(false);
});

afterEach(() => {
  stop?.();
  stop = null;
  resetSiteCheckDiagnosticsForTest();
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

describe('timestamp diagnostics', () => {
  it('tells marker kinds and interfaces apart', () => {
    expect(markerKind('s-0123abcd')).toBe('s-');
    expect(markerKind('rt-anything')).toBe('rt-');
    expect(markerKind('u-3')).toBe('u-');
    expect(markerKind('x')).toBe('other');
    mountReact(exchange(1, [REPLY_A]));
    expect(detectGeminiInterface()).toBe('react');
    document.body.innerHTML = '<input-area-v2><rich-textarea></rich-textarea></input-area-v2>';
    expect(detectGeminiInterface()).toBe('angular');
    document.body.innerHTML = '<div></div>';
    expect(detectGeminiInterface()).toBe('unknown');
  });

  it('reports a React page by counts and id shapes only', () => {
    mountReact(
      exchange(1, [REPLY_A]),
      exchange(1, [REPLY_B]),
      exchange(2, [OPAQUE, REPLY_A]),
      exchange(1, [], true),
    );
    state.value = {
      hydrated: true,
      enabled: true,
      collector: {
        observing: true,
        writeFailed: false,
        markerIds: ['s-0123456789abcdef', 's-fedcba9876543210', 'u-2', 'u-3'],
        startupEnded: true,
        shown: 0,
      },
    };
    vi.mocked(historyTimestampStore.getTurns).mockReturnValue([
      { turnId: 's-0123456789abcdef', userText: 'secret prompt', timestampMs: 1 },
    ]);
    stop = startTimestampDiagnostics();
    postStats({
      responses: 5,
      captured: 1,
      rpcids: [
        ['hNvQHb', 1],
        ['MaZiqc', 4],
        ['bad name!', 2],
      ],
    });

    const [section] = collectSiteCheckDiagnostics();
    expect(section.name).toBe(TIMESTAMP_DIAGNOSTICS_NAME);
    expect(section.warning).toBe('times-unavailable');
    expect(rows()).toEqual({
      interface: 'react',
      'route accepted': 'yes',
      'service running': 'yes',
      'setting on': 'yes',
      'collector mounted': 'yes',
      'collector observing': 'yes',
      'startup window ended': 'yes',
      'turn markers': '4',
      'marker kinds': 's- 2, rt- 0, u- 2, other 0',
      'turns with a shown time': '0',
      articles: '4',
      'prompts/reply ids per article': '1/1 ×2, 1/0 ×1, 2/2 ×1',
      // The two-prompt article lists both replies after both prompts: the first prompt has none.
      'reply ids per prompt': '0 ×2, 1 ×2, 2+ ×1',
      'reply id shapes': 'r_hex16 ×3, other(len 17: lower+upper+digit+_+-+:) ×1',
      'batchexecute responses': '5',
      rpcids: 'hNvQHb 1, MaZiqc 4',
      'hNvQHb captures': '1',
      observer: 'absent',
      'stats asked/answered': '3/1',
      'history turns (this chat)': '1',
      'history id list (this chat)': 'no',
      'markers matching history': '1',
    });
    const text = JSON.stringify(section);
    for (const secret of [REPLY_A, REPLY_B, '26dfc929fd75fe3d', 'secret', '0123456789abcdef']) {
      expect(text).not.toContain(secret);
    }
  });

  it('says when the collector never mounted and the observer never answered', () => {
    mountReact(exchange(1, [REPLY_A]));
    state.value = { hydrated: true, enabled: false, collector: null };
    stop = startTimestampDiagnostics();
    expect(rows()).toMatchObject({
      'setting on': 'no',
      'collector mounted': 'no',
      'collector observing': '—',
      'startup window ended': '—',
      'turn markers': '0',
      'history observer': 'no reply',
    });
  });

  it('reports an Angular page without the React rows', () => {
    document.body.innerHTML = `<div class="conversation-container" id="0123456789abcdef"><user-query></user-query><model-response></model-response></div><input-area-v2><rich-textarea></rich-textarea></input-area-v2>`;
    state.value = {
      hydrated: true,
      enabled: true,
      collector: {
        observing: true,
        writeFailed: false,
        markerIds: ['s-0123456789abcdef'],
        startupEnded: true,
        shown: 1,
      },
    };
    const result = Object.fromEntries(
      readTimestampDiagnostics().map((row) => [row.key, row.value]),
    );
    expect(result).toMatchObject({
      interface: 'angular',
      'marker kinds': 's- 1, rt- 0, u- 0, other 0',
      'turns with a shown time': 1,
    });
    expect('articles' in result).toBe(false);
  });

  it('stops contributing once the feature stops', () => {
    stop = startTimestampDiagnostics();
    expect(collectSiteCheckDiagnostics()).toHaveLength(1);
    stop();
    stop = null;
    expect(collectSiteCheckDiagnostics()).toEqual([]);
  });
});
