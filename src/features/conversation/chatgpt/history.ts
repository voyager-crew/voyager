import { readChatGptAccountKey, routeAccount } from '@/core/chatgpt/account';
import { isRecord } from '@/core/utils/record';

import { parseTurnsBefore, parseCurrentBranch, type ChatGptApiTurn } from './historyData';
import { abortError, wait } from './timing';

export { parseTurnsBefore, parseCurrentBranch, type ChatGptApiTurn } from './historyData';

/** The conversation id of a `/c/<id>` route, project and GPT routes included. */
export function chatGptConversationId(url: string): string | null {
  const match = new URL(url, location.href).pathname.match(/\/c\/([A-Za-z0-9_-]{1,128})\/?$/);
  return match?.[1] ?? null;
}

/** Same-origin paths the reader requests; the timeline takes them from site data. */
export interface ChatGptHistoryEndpoints {
  readonly sessionPath: string;
  /** Contains `{conversationId}` once. */
  readonly conversationPath: string;
}

const DEFAULT_ENDPOINTS: ChatGptHistoryEndpoints = {
  sessionPath: '/api/auth/session',
  conversationPath: '/backend-api/conversation/{conversationId}',
};

/** The session's request headers. The token stays in this content script. */
async function readSessionHeaders(
  sessionPath: string,
  signal?: AbortSignal,
): Promise<Record<string, string>> {
  const response = await fetch(sessionPath, {
    credentials: 'include',
    cache: 'no-store',
    signal,
  });
  if (!response.ok) throw new Error(`chatgpt_export_history_session:${response.status}`);
  const payload: unknown = await response.json();
  const session = isRecord(payload) ? payload : null;
  const token = session?.accessToken;
  if (typeof token !== 'string' || !token) throw new Error('chatgpt_export_history_session');
  const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
  const account = session?.account;
  // A workspace's conversations are read under its account, as ChatGPT's own requests do.
  if (
    isRecord(account) &&
    account.structure === 'workspace' &&
    typeof account.id === 'string' &&
    account.id
  )
    headers['ChatGPT-Account-Id'] = account.id;
  return headers;
}

/** The longest Retry-After the export waits out once, in seconds. */
const MAX_RETRY_AFTER_S = 20;
/** Answers that mean the remembered session no longer holds: expired, or another account. */
const STALE_SESSION = new Set([401, 403, 404]);

interface HistorySession {
  readonly slot: string | null;
  readonly account: string | null;
  headers: ReturnType<typeof readSessionHeaders> | null;
  tree: {
    readonly conversationId: string;
    readonly data: unknown;
    readonly expiresAt: number;
  } | null;
}

function historyOwner() {
  return typeof document === 'undefined'
    ? { slot: null, account: null }
    : {
        slot: routeAccount(document.location?.pathname ?? ''),
        account: readChatGptAccountKey(document),
      };
}

/** Only an identified account can reuse a read (#1071). A slot alone can change users.
 * Keep this cache weak so an idle tab cannot pin a conversation or session credentials. */
export class ChatGptHistoryReader {
  private cache?: WeakRef<HistorySession>;

  private begin(signal?: AbortSignal): HistorySession {
    if (signal?.aborted) throw abortError();
    const owner = historyOwner();
    const prior = this.cache?.deref();
    if (prior && prior.account === owner.account && prior.slot === owner.slot) return prior;
    const session = { ...owner, headers: null, tree: null };
    this.cache = owner.account ? new WeakRef(session) : undefined;
    return session;
  }

  private assertSession(session: HistorySession, signal?: AbortSignal): void {
    if (signal?.aborted) throw abortError();
    const owner = historyOwner();
    if (
      session.slot !== owner.slot ||
      session.account !== owner.account ||
      (session.account && this.cache?.deref() !== session)
    ) {
      if (this.cache?.deref() === session) this.cache = undefined;
      throw new Error('chatgpt_export_conversation_changed');
    }
  }

  constructor(private readonly endpoints: ChatGptHistoryEndpoints = DEFAULT_ENDPOINTS) {}

  /**
   * Read every turn of the conversation at `url` on its saved branch. Always
   * a fresh read: the conversation may have grown since the tree was kept.
   */
  async currentBranch(url: string, signal?: AbortSignal): Promise<ChatGptApiTurn[]> {
    const conversationId = chatGptConversationId(url);
    if (!conversationId) throw new Error('chatgpt_export_history_unavailable');
    return this.branchOf(conversationId, signal);
  }

  /** Every turn on the saved branch of the conversation with this id; a fresh read. */
  async branchOf(conversationId: string, signal?: AbortSignal): Promise<ChatGptApiTurn[]> {
    const session = this.begin(signal);
    const data = await this.readConversation(session, conversationId, signal);
    this.assertSession(session, signal);
    // Navigation only needs the parsed branch. Do not keep the source tree.
    return parseCurrentBranch(data);
  }

  /** Read the turns before `beforeId` in the conversation at `url`. */
  async turnsBefore(
    url: string,
    beforeId: string,
    signal?: AbortSignal,
  ): Promise<ChatGptApiTurn[]> {
    const conversationId = chatGptConversationId(url);
    if (!conversationId) throw new Error('chatgpt_export_history_unavailable');
    const session = this.begin(signal);
    const tree = session.tree;
    if (
      tree?.conversationId === conversationId &&
      tree.expiresAt > Date.now() &&
      hasNode(tree.data, beforeId)
    ) {
      return parseTurnsBefore(tree.data, beforeId);
    }
    const data = await this.readConversation(session, conversationId, signal);
    this.assertSession(session, signal);
    const turns = parseTurnsBefore(data, beforeId);
    // A burst of exports can hit 429. Only reuse the raw tree for that short window.
    if (session.account)
      session.tree = { conversationId, data, expiresAt: Date.now() + MAX_RETRY_AFTER_S * 1000 };
    return turns;
  }

  private async sessionHeaders(
    session: HistorySession,
    signal?: AbortSignal,
  ): Promise<Record<string, string>> {
    if (!session.headers) {
      // A shared request cannot belong to the first caller's cancellation signal.
      const pending = readSessionHeaders(
        this.endpoints.sessionPath,
        session.account ? undefined : signal,
      );
      session.headers = pending;
      pending.catch(() => {
        if (session.headers === pending) session.headers = null;
      });
    }
    const headers = session.headers;
    if (!signal || !session.account) return headers;
    return new Promise((resolve, reject) => {
      const cancel = () => reject(abortError());
      signal.addEventListener('abort', cancel, { once: true });
      headers.then(resolve, reject).finally(() => signal.removeEventListener('abort', cancel));
    });
  }

  private async readConversation(
    session: HistorySession,
    conversationId: string,
    signal?: AbortSignal,
  ): Promise<unknown> {
    const endpoint = this.endpoints.conversationPath.replace(
      '{conversationId}',
      encodeURIComponent(conversationId),
    );
    const remembered = session.headers;
    const request = async () => {
      this.assertSession(session, signal);
      const headers = await this.sessionHeaders(session, signal);
      this.assertSession(session, signal);
      return fetch(endpoint, {
        credentials: 'include',
        cache: 'no-store',
        headers,
        signal,
      });
    };
    let response = await request();
    this.assertSession(session, signal);
    if (remembered && STALE_SESSION.has(response.status)) {
      // A parallel reader may have replaced the same stale token already.
      if (session.headers === remembered) session.headers = null;
      response = await request();
    }
    // Measured live: a burst of reads answers 429 with a Retry-After of ~15s.
    const retryAfter = Number(response.headers.get('retry-after'));
    if (response.status === 429 && retryAfter > 0 && retryAfter <= MAX_RETRY_AFTER_S) {
      await wait(retryAfter * 1000, signal);
      response = await request();
    }
    if (!response.ok) throw new Error(`chatgpt_export_history_fetch:${response.status}`);
    const data: unknown = await response.json();
    if (
      isRecord(data) &&
      typeof data.conversation_id === 'string' &&
      data.conversation_id !== conversationId
    )
      throw new Error('chatgpt_export_history_mismatch');
    return data;
  }
}

function hasNode(data: unknown, id: string): boolean {
  return isRecord(data) && isRecord(data.mapping) && isRecord(data.mapping[id]);
}
