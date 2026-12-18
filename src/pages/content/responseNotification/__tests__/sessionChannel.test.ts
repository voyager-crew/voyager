// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://gemini.google.com/app/chat-a" }
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const SOURCE = 'gemini-voyager-response-complete-observer';
const CHANNEL = 'https://geminiweb-pa.clients6.google.com/v1/processSession';
const script = [
  'public/response-complete-observer.js',
  'public/gemini-session-channel.js',
  'public/gemini-network-observer.js',
]
  .map((path) => readFileSync(resolve(process.cwd(), path), 'utf-8'))
  .join('\n');

class FakeXMLHttpRequest {
  status = 0;
  private listeners = new Map<string, Array<() => void>>();
  open(_method: string, _url: string): void {}
  send(_body?: string): void {}
  addEventListener(type: string, listener: () => void): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }
  removeEventListener(): void {}
  fire(...types: string[]): void {
    for (const type of types) for (const listener of this.listeners.get(type) ?? []) listener();
  }
}

function varint(value: number): number[] {
  const bytes: number[] = [];
  for (; value > 0x7f; value >>>= 7) bytes.push((value & 0x7f) | 0x80);
  return [...bytes, value];
}

function field(number: number, payload: number[]): number[] {
  return [...varint((number << 3) | 2), ...varint(payload.length), ...payload];
}

/** A forward map body as Gemini's WebChannel sends it. */
function body(message: number[]): string {
  const data = btoa(String.fromCharCode(...message));
  return new URLSearchParams({
    count: '1',
    ofs: '3',
    req0___data__: data,
  }).toString();
}

/** Gemini's turn message: field 2 { 1: 1, 9 { 1: text } }. */
function turn(text: string): string {
  return body(field(2, [0x08, 0x01, ...field(9, field(1, [...new TextEncoder().encode(text)]))]));
}

const SESSION_CONFIG = body(field(1, field(4, [...new TextEncoder().encode('x'.repeat(1200))])));
const TURN_DONE = body([0x22, 0x02, 0x08, 0x01]);

function xhr(method: string, url: string, sent = ''): FakeXMLHttpRequest {
  const request = new window.XMLHttpRequest() as unknown as FakeXMLHttpRequest;
  request.open(method, url);
  request.send(sent);
  return request;
}

const backchannel = (sid = 'S1') =>
  xhr('GET', `${CHANNEL}?gsessionid=g&VER=8&RID=rpc&SID=${sid}&AID=0&CI=0&TYPE=xmlhttp`);
const forward = (sent: string, sid = 'S1') =>
  xhr('POST', `${CHANNEL}?VER=8&gsessionid=g&SID=${sid}&RID=2&AID=0`, sent);

let messages: Array<{ type: string; payload: Record<string, unknown> }>;

function install(notify = true): void {
  // oxlint-disable-next-line no-eval -- evaluating the page script under test is the point
  (0, eval)(script);
  if (!notify)
    delete (window as { __gvResponseCompleteObserverInstalled?: boolean })
      .__gvResponseCompleteObserverInstalled;
}

beforeEach(() => {
  window.dispatchEvent(new Event('beforeunload'));
  delete (window as { __gvHistoryObserverInstalled?: boolean }).__gvHistoryObserverInstalled;
  Object.defineProperty(window, 'XMLHttpRequest', {
    value: FakeXMLHttpRequest,
    writable: true,
    configurable: true,
  });
  messages = [];
  vi.spyOn(window, 'postMessage').mockImplementation((message: unknown) => {
    const data = message as {
      source?: string;
      type: string;
      payload: Record<string, unknown>;
    };
    if (data?.source === SOURCE) messages.push({ type: data.type, payload: data.payload });
  });
});

afterEach(() => {
  document.body.innerHTML = '';
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('Gemini processSession turns', () => {
  it('starts on the turn message and completes when the page closes its backchannel', () => {
    install();
    const channel = backchannel();
    forward(SESSION_CONFIG);
    expect(messages).toEqual([]);

    forward(turn('说你好 😀'));
    expect(messages).toEqual([
      {
        type: 'request-start',
        payload: {
          requestId: 1,
          url: CHANNEL,
          pageUrl: 'https://gemini.google.com/app/chat-a',
          prompt: '说你好 😀',
        },
      },
    ]);

    forward(TURN_DONE);
    channel.fire('abort', 'loadend');
    expect(messages.slice(1)).toEqual([
      {
        type: 'request-complete',
        payload: expect.objectContaining({
          requestId: 1,
          url: CHANNEL,
          outcome: 'success',
          shouldNotify: true,
          conversationId: null,
        }),
      },
    ]);
  });

  it('keeps the turn open across a backchannel the server recycles', () => {
    vi.useFakeTimers();
    install();
    const first = backchannel();
    forward(turn('hi'));
    first.status = 200;
    first.fire('load', 'loadend');
    const second = backchannel();
    vi.advanceTimersByTime(10_000);
    expect(messages.map(({ type }) => type)).toEqual(['request-start']);

    second.fire('abort', 'loadend');
    expect(messages.at(-1)).toMatchObject({
      type: 'request-complete',
      payload: { outcome: 'success' },
    });
  });

  it.each([
    [200, 'success'],
    [503, 'failed'],
  ])('ends a turn whose backchannel closed with %s and never came back', (status, outcome) => {
    vi.useFakeTimers();
    install();
    const channel = backchannel();
    forward(turn('hi'));
    channel.status = status;
    channel.fire('loadend');
    expect(messages).toHaveLength(1);
    vi.advanceTimersByTime(3000);
    expect(messages.at(-1)).toMatchObject({
      type: 'request-complete',
      payload: { outcome, shouldNotify: outcome === 'success' },
    });
  });

  it('reports a stopped turn as cancelled', () => {
    install();
    const channel = backchannel();
    forward(turn('hi'));
    const stop = document.createElement('button');
    stop.setAttribute('aria-label', 'Stop response');
    document.body.appendChild(stop);
    stop.click();
    channel.fire('abort', 'loadend');
    expect(messages.at(-1)).toMatchObject({
      type: 'request-complete',
      payload: { outcome: 'cancelled', shouldNotify: false },
    });
  });

  it('starts a turn of an unknown shape without a prompt, leaving the prompt to the page', () => {
    install();
    backchannel();
    forward(body(field(2, [0x08, 0x01, ...field(12, [0xff, 0xfe])])));
    expect(messages).toEqual([
      {
        type: 'request-start',
        payload: expect.not.objectContaining({ prompt: expect.anything() }),
      },
    ]);
  });

  it('counts one turn per session and ignores undecodable or unrelated messages', () => {
    install();
    backchannel();
    forward('count=1&ofs=0&req0___data__=%%%');
    forward(turn('hi'));
    forward(turn('again'));
    backchannel('S2');
    forward('count=1&ofs=0&req0___data__=' + encodeURIComponent('not base64!'), 'S2');
    expect(messages.map(({ type }) => type)).toEqual(['request-start']);
  });

  it('stays silent unless completion notifications are on', () => {
    install(false);
    const channel = backchannel();
    forward(turn('hi'));
    channel.fire('abort', 'loadend');
    expect(messages).toEqual([]);
  });
});
