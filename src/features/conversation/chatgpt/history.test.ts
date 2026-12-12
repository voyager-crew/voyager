// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://chatgpt.com/u/0/c/thread" }
import { afterEach, expect, it, vi } from 'vitest';

import { ChatGptHistoryReader } from './history';

function switchWorkspace(workspace: string): void {
  document.documentElement.setAttribute('data-theme-user-id', 'viewer');
  document.documentElement.setAttribute('data-theme-account-id', workspace);
}

function thread(text: string, id = 'thread'): Response {
  return Response.json({
    conversation_id: id,
    current_node: 'last',
    mapping: {
      first: {
        id: 'first',
        parent: null,
        message: {
          id: 'first',
          recipient: 'all',
          author: { role: 'user' },
          content: { content_type: 'text', parts: [text] },
        },
      },
      last: { id: 'last', parent: 'first', message: null },
    },
  });
}

afterEach(() => {
  history.replaceState(null, '', '/u/0/c/thread');
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.documentElement.removeAttribute('data-theme-user-id');
  document.documentElement.removeAttribute('data-theme-account-id');
});

it('invalidates both the tree and session when a workspace changes at the same URL', async () => {
  const reader = new ChatGptHistoryReader();
  let count = 0;
  const request = vi.fn(async (input: RequestInfo | URL) => {
    if (String(input) === '/api/auth/session') {
      count++;
      return Response.json({ accessToken: 'session-' + count });
    }
    return thread('workspace-' + count);
  });
  vi.stubGlobal('fetch', request);
  switchWorkspace('first');
  expect(await reader.turnsBefore(location.href, 'last')).toMatchObject([{ user: 'workspace-1' }]);
  switchWorkspace('second');
  expect(await reader.turnsBefore(location.href, 'last')).toMatchObject([{ user: 'workspace-2' }]);
  expect(request).toHaveBeenCalledTimes(4);
  expect(request).toHaveBeenLastCalledWith(
    '/backend-api/conversation/thread',
    expect.objectContaining({
      headers: { Authorization: 'Bearer session-2' },
    }),
  );
});

it('rejects a response that arrived after the previous account disappeared', async () => {
  const reader = new ChatGptHistoryReader();
  switchWorkspace('first');
  vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
    if (String(input) === '/api/auth/session') return Response.json({ accessToken: 'first' });
    document.documentElement.removeAttribute('data-theme-user-id');
    return thread('previous workspace');
  });
  await expect(reader.branchOf('thread')).rejects.toThrow('chatgpt_export_conversation_changed');
});

it('never sends session headers learned during a workspace switch', async () => {
  const reader = new ChatGptHistoryReader();
  switchWorkspace('first');
  const pending = Promise.withResolvers<Response>();
  const request = vi.fn(() => pending.promise);
  vi.stubGlobal('fetch', request);
  const read = reader.branchOf('thread');
  switchWorkspace('second');
  pending.resolve(Response.json({ accessToken: 'previous' }));
  await expect(read).rejects.toThrow('chatgpt_export_conversation_changed');
  expect(request).toHaveBeenCalledTimes(1);
});

it('refuses a response explicitly naming another conversation', async () => {
  vi.stubGlobal('fetch', async (input: RequestInfo | URL) =>
    String(input) === '/api/auth/session'
      ? Response.json({ accessToken: 'current' })
      : thread('other conversation', 'other'),
  );
  await expect(new ChatGptHistoryReader().currentBranch(location.href)).rejects.toThrow(
    'chatgpt_export_history_mismatch',
  );
});

it.each(['/c/thread', '/u/0/c/thread'])(
  'never reuses a session or a tree without a verified account at %s',
  async (url) => {
    history.replaceState(null, '', url);
    const reader = new ChatGptHistoryReader();
    let calls = 0;
    vi.stubGlobal('fetch', async (input: RequestInfo | URL) =>
      String(input) === '/api/auth/session'
        ? Response.json({ accessToken: 'token-' + ++calls })
        : thread('message-' + calls),
    );
    expect(await reader.turnsBefore(location.href, 'last')).toMatchObject([{ user: 'message-1' }]);
    expect(await reader.turnsBefore(location.href, 'last')).toMatchObject([{ user: 'message-2' }]);
  },
);

it('uses a fresh export read after a timeline request and retains only proven export history', async () => {
  switchWorkspace('team');
  const reader = new ChatGptHistoryReader();
  let reads = 0;
  vi.stubGlobal('fetch', async (input: RequestInfo | URL) =>
    String(input) === '/api/auth/session'
      ? Response.json({ accessToken: 'token' })
      : thread('message-' + ++reads),
  );
  expect(await reader.branchOf('thread')).toMatchObject([{ user: 'message-1' }]);
  expect(await reader.turnsBefore(location.href, 'last')).toMatchObject([{ user: 'message-2' }]);
  expect(await reader.turnsBefore(location.href, 'last')).toMatchObject([{ user: 'message-2' }]);
  vi.useFakeTimers();
  vi.advanceTimersByTime(21_000);
  expect(await reader.turnsBefore(location.href, 'last')).toMatchObject([{ user: 'message-3' }]);
  const cancelled = AbortSignal.abort();
  await expect(reader.turnsBefore(location.href, 'last', cancelled)).rejects.toMatchObject({
    name: 'AbortError',
  });
});

it.each([0, 1])('cancels only caller %i during a shared session request', async (cancel) => {
  switchWorkspace('team');
  const reader = new ChatGptHistoryReader();
  const session = Promise.withResolvers<Response>();
  const request = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input) === '/api/auth/session') {
      init?.signal?.addEventListener('abort', () =>
        session.reject(new DOMException('Cancelled', 'AbortError')),
      );
      return session.promise;
    }
    return thread('available');
  });
  vi.stubGlobal('fetch', request);
  const controllers = [new AbortController(), new AbortController()];
  const reads = controllers.map(({ signal }) => reader.branchOf('thread', signal));
  controllers[cancel].abort();
  await expect(reads[cancel]).rejects.toMatchObject({ name: 'AbortError' });
  session.resolve(Response.json({ accessToken: 'token' }));
  await expect(reads[1 - cancel]).resolves.toMatchObject([{ user: 'available' }]);
  expect(request).toHaveBeenCalledTimes(2);
});
