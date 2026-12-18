// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://gemini.google.com/app/chat-a" }
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const SOURCE = 'gemini-voyager-response-complete-observer';
const CHANNEL = 'https://geminiweb-pa.clients6.google.com/v1/processSession';
const GRACE_MS = 3000;
const script = [
  'public/response-complete-observer.js',
  'public/gemini-session-channel.js',
  'public/gemini-network-observer.js',
]
  .map((path) => readFileSync(resolve(process.cwd(), path), 'utf-8'))
  .join('\n');

/** An XHR whose events the test fires; listeners are real so removal is observable. */
class FakeXMLHttpRequest {
  static throwOnSend = false;
  status = 0;
  private listeners = new Map<string, Set<() => void>>();
  open(_method: string, _url: string): void {}
  send(_body?: string): void {
    if (FakeXMLHttpRequest.throwOnSend) throw new DOMException('blocked', 'NetworkError');
  }
  addEventListener(type: string, listener: () => void): void {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)!.add(listener);
  }
  removeEventListener(type: string, listener: () => void): void {
    this.listeners.get(type)?.delete(listener);
  }
  fire(...types: string[]): void {
    for (const type of types) for (const listener of this.listeners.get(type) ?? []) listener();
  }
  /** Headers arrived with this status. */
  respond(status: number): void {
    this.status = status;
    this.fire('readystatechange');
  }
  /** The server finished the response. */
  complete(status: number): void {
    this.respond(status);
    this.fire('load', 'loadend');
  }
  /** The page aborted the request: the browser zeroes the status first. */
  abort(): void {
    this.status = 0;
    this.fire('abort', 'loadend');
  }
}

function varint(value: number): number[] {
  const bytes: number[] = [];
  for (; value > 0x7f; value = Math.floor(value / 128)) bytes.push((value % 128) | 0x80);
  return [...bytes, value];
}

function field(number: number, payload: number[]): number[] {
  return [...varint((number << 3) | 2), ...varint(payload.length), ...payload];
}

const encode = (text: string) => [...new TextEncoder().encode(text)];

/** A forward map body as Gemini's WebChannel sends it. */
function body(...messages: Array<number[] | string>): string {
  const params = new URLSearchParams({ count: String(messages.length), ofs: '3' });
  messages.forEach((message, index) =>
    params.set(
      `req${index}___data__`,
      typeof message === 'string' ? message : btoa(String.fromCharCode(...message)),
    ),
  );
  return params.toString();
}

/** Gemini's turn message: field 2 { 1: 1, 9 { 1: text } }. */
const turnMessage = (text: string, before: number[] = []) =>
  field(2, [...before, 0x08, 0x01, ...field(9, field(1, encode(text)))]);
const turn = (text: string) => body(turnMessage(text));

const SESSION_CONFIG = body(field(1, field(4, encode('x'.repeat(1200)))));
const TURN_DONE = body([0x22, 0x02, 0x08, 0x01]);

function xhr(method: string, url: string, sent = '', request?: FakeXMLHttpRequest) {
  const target = request ?? (new window.XMLHttpRequest() as unknown as FakeXMLHttpRequest);
  target.open(method, url);
  target.send(sent);
  return target;
}

const backchannelUrl = (sid: string) =>
  `${CHANNEL}?gsessionid=g&VER=8&RID=rpc&SID=${sid}&AID=0&CI=0&TYPE=xmlhttp`;
/** An open backchannel that has started streaming a 2xx response. */
function backchannel(sid = 'S1', request?: FakeXMLHttpRequest): FakeXMLHttpRequest {
  const channel = xhr('GET', backchannelUrl(sid), '', request);
  channel.respond(200);
  return channel;
}
const forward = (sent: string, sid = 'S1', base = CHANNEL) =>
  xhr('POST', `${base}?VER=8&gsessionid=g&SID=${sid}&RID=2&AID=0`, sent);

let messages: Array<{ type: string; payload: Record<string, unknown> }>;
const types = () => messages.map(({ type }) => type);
const outcome = () => messages.at(-1)?.payload.outcome;

function install(notify = true): void {
  // oxlint-disable-next-line no-eval -- evaluating the page script under test is the point
  (0, eval)(script);
  if (!notify)
    delete (window as { __gvResponseCompleteObserverInstalled?: boolean })
      .__gvResponseCompleteObserverInstalled;
}

/** The normal turn: delivered, answered over the backchannel, then closed by the page. */
function answeredTurn(text = 'hi', sid = 'S1') {
  const channel = backchannel(sid);
  forward(turn(text), sid).complete(200);
  forward(TURN_DONE, sid).complete(200);
  channel.abort();
  return channel;
}

beforeEach(() => {
  vi.useFakeTimers();
  window.dispatchEvent(new Event('beforeunload'));
  delete (window as { __gvHistoryObserverInstalled?: boolean }).__gvHistoryObserverInstalled;
  FakeXMLHttpRequest.throwOnSend = false;
  Object.defineProperty(window, 'XMLHttpRequest', {
    value: FakeXMLHttpRequest,
    writable: true,
    configurable: true,
  });
  messages = [];
  vi.spyOn(window, 'postMessage').mockImplementation((message: unknown) => {
    const data = message as { source?: string; type: string; payload: Record<string, unknown> };
    if (data?.source === SOURCE) messages.push({ type: data.type, payload: data.payload });
  });
});

afterEach(() => {
  document.body.innerHTML = '';
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('Gemini processSession turns', () => {
  it('starts on the turn message and completes once the page closes an answered backchannel', () => {
    install();
    const channel = backchannel();
    forward(SESSION_CONFIG).complete(200);
    expect(messages).toEqual([]);

    forward(turn('说你好 😀')).complete(200);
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

    forward(TURN_DONE).complete(200);
    channel.abort();
    vi.advanceTimersByTime(GRACE_MS);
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

  it('keeps the turn open across a backchannel the server recycles or a stalled one the channel replaces', () => {
    install();
    const first = backchannel();
    forward(turn('hi')).complete(200);
    first.complete(200);
    const second = backchannel();
    second.abort();
    const third = backchannel();
    vi.advanceTimersByTime(10_000);
    expect(types()).toEqual(['request-start']);

    third.abort();
    vi.advanceTimersByTime(GRACE_MS);
    expect(outcome()).toBe('success');
  });

  it.each([
    [200, 'success'],
    [503, 'failed'],
  ])('ends a turn whose backchannel closed with %s and never came back', (status, expected) => {
    install();
    const channel = xhr('GET', backchannelUrl('S1'));
    forward(turn('hi')).complete(200);
    channel.complete(status);
    vi.advanceTimersByTime(GRACE_MS - 1);
    expect(types()).toEqual(['request-start']);
    vi.advanceTimersByTime(1);
    expect(messages.at(-1)).toMatchObject({
      type: 'request-complete',
      payload: { outcome: expected, shouldNotify: expected === 'success' },
    });
  });

  it('reports a stopped turn as cancelled', () => {
    install();
    const channel = backchannel();
    forward(turn('hi')).complete(200);
    const stop = document.createElement('button');
    stop.setAttribute('aria-label', 'Stop response');
    document.body.appendChild(stop);
    stop.click();
    channel.abort();
    vi.advanceTimersByTime(GRACE_MS);
    expect(messages.at(-1)).toMatchObject({
      type: 'request-complete',
      payload: { outcome: 'cancelled', shouldNotify: false },
    });
  });

  it.each([
    ['rejected', (request: FakeXMLHttpRequest) => request.complete(500)],
    ['offline', (request: FakeXMLHttpRequest) => request.fire('error', 'loadend')],
    ['aborted', (request: FakeXMLHttpRequest) => request.abort()],
  ])('does not announce a %s send when the channel then aborts its backchannel', (_name, fail) => {
    install();
    const channel = backchannel();
    fail(forward(turn('hi')));
    channel.abort();
    vi.advanceTimersByTime(GRACE_MS);
    expect(outcome()).toBe('failed');
  });

  it('does not announce a stalled backchannel the page aborts before any 2xx response', () => {
    install();
    const channel = xhr('GET', backchannelUrl('S1'));
    forward(turn('hi')).complete(200);
    channel.abort();
    vi.advanceTimersByTime(GRACE_MS);
    expect(outcome()).toBe('failed');
  });

  it.each(['closed before the send', 'never opened'])(
    'still ends a failed send whose backchannel was %s',
    (state) => {
      install();
      if (state === 'closed before the send') backchannel().abort();
      forward(turn('hi')).complete(429);
      vi.advanceTimersByTime(GRACE_MS);
      expect(types()).toEqual(['request-start', 'request-complete']);
      expect(outcome()).toBe('failed');
    },
  );

  it('announces a turn whose first send failed and whose retry was delivered', () => {
    install();
    const channel = backchannel();
    forward(turn('hi')).complete(503);
    vi.advanceTimersByTime(GRACE_MS - 1);
    forward(turn('hi')).complete(200);
    channel.abort();
    vi.advanceTimersByTime(GRACE_MS);
    expect(types()).toEqual(['request-start', 'request-complete']);
    expect(outcome()).toBe('success');
  });

  it('ends a turn as failed when its send throws', () => {
    install();
    FakeXMLHttpRequest.throwOnSend = true;
    expect(() => forward(turn('hi'))).toThrow();
    vi.advanceTimersByTime(GRACE_MS);
    expect(types()).toEqual(['request-start', 'request-complete']);
    expect(outcome()).toBe('failed');
  });

  it('does not count a backchannel whose send threw as open', () => {
    install();
    FakeXMLHttpRequest.throwOnSend = true;
    expect(() => xhr('GET', backchannelUrl('S1'))).toThrow();
    FakeXMLHttpRequest.throwOnSend = false;
    forward(turn('hi')).complete(200);
    vi.advanceTimersByTime(GRACE_MS);
    expect(types()).toEqual(['request-start', 'request-complete']);
    expect(outcome()).toBe('failed');
  });

  it('forgets an earlier use of a reused backchannel XHR', () => {
    install();
    const channel = backchannel();
    channel.abort();
    forward(turn('hi')).complete(200);
    xhr('GET', backchannelUrl('S1'), '', channel);
    channel.complete(503);
    vi.advanceTimersByTime(GRACE_MS);
    expect(outcome()).toBe('failed');
  });

  it('reads the prompt past 64-bit varints such as timestamps and negative ints', () => {
    install();
    const timestamp = [0x18, ...varint(1_797_625_858_000)];
    const negative = [0x20, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0x01];
    backchannel();
    forward(body(turnMessage('hi', [...timestamp, ...negative])));
    expect(messages[0]).toMatchObject({ type: 'request-start', payload: { prompt: 'hi' } });
  });

  it('finds a turn after an undecodable map entry', () => {
    install();
    backchannel();
    forward(body('!!not base64!!', turnMessage('hi')));
    expect(messages[0]).toMatchObject({ type: 'request-start', payload: { prompt: 'hi' } });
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

  it('accepts the bare googleapis host and nothing outside Google', () => {
    install();
    forward(turn('hi'), 'S1', 'https://geminiweb-pa.googleapis.com/v1/processSession');
    forward(turn('hi'), 'S2', 'https://geminiweb-pa.google.com.example.net/v1/processSession');
    expect(types()).toEqual(['request-start']);
  });

  it('counts one turn per session and finishes every turn it started', () => {
    install();
    answeredTurn('first', 'S1');
    forward(turn('again'), 'S1').complete(200);
    answeredTurn('second', 'S2');
    vi.advanceTimersByTime(GRACE_MS);
    expect(types()).toEqual([
      'request-start',
      'request-start',
      'request-complete',
      'request-complete',
    ]);
  });

  it('stays silent unless completion notifications are on', () => {
    install(false);
    answeredTurn();
    vi.advanceTimersByTime(GRACE_MS);
    expect(messages).toEqual([]);
  });
});
