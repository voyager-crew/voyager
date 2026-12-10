/**
 * The bridge tabs the background manages across all supported sites (spec §3.1).
 * Only the background opens and closes them, so pages never navigate via `location.*`.
 */
import type { BridgeSite, ConversationOpenParams } from '@/features/bridge/protocol';

import { bridgeSiteForHost, bridgeSiteMeta, resolveBridgeSite } from './bridgeSites';
import type { BridgeTabRecord, BridgeTaskStore } from './bridgeTaskStore';

export const CHATGPT_BRIDGE_ORIGIN = 'https://chatgpt.com';

export interface TabsApi {
  create(props: { url: string; active: boolean }): Promise<{ id?: number } | undefined>;
  remove(tabId: number): Promise<void>;
  /** `frozen` only where the browser reports it (Chrome 132 and later). */
  get(tabId: number): Promise<{ id?: number; url?: string; frozen?: boolean } | undefined>;
  sendMessage(tabId: number, message: unknown, options?: { documentId?: string }): Promise<unknown>;
}

/** The page a document runs in: its tab, nonce and (Chrome only) documentId. */
export interface ContentHolder {
  readonly tabId: number;
  readonly docNonce: string;
  readonly documentId?: string;
}

const seg = (id: string): string => encodeURIComponent(id);

export function conversationUrl(conversationIdOrParams?: string | ConversationOpenParams): string {
  if (typeof conversationIdOrParams === 'string' || conversationIdOrParams === undefined) {
    return conversationIdOrParams
      ? `${CHATGPT_BRIDGE_ORIGIN}/c/${seg(conversationIdOrParams)}`
      : `${CHATGPT_BRIDGE_ORIGIN}/`;
  }
  const params = conversationIdOrParams;
  const site = resolveBridgeSite(params.site);
  const origin = bridgeSiteMeta(site).origin;
  const conversationId = 'conversationId' in params ? params.conversationId : undefined;
  const projectId = params.projectId;
  const gemId = params.gemId;
  const notebookId = 'notebookId' in params ? params.notebookId : undefined;

  if (site === 'chatgpt') {
    if (projectId && conversationId)
      return `${origin}/g/${seg(projectId)}/c/${seg(conversationId)}`;
    if (projectId) return `${origin}/g/${seg(projectId)}/project`;
    return conversationId ? `${origin}/c/${seg(conversationId)}` : `${origin}/`;
  }
  if (site === 'gemini') {
    if (gemId) {
      return conversationId
        ? `${origin}/gem/${seg(gemId)}/${seg(conversationId)}`
        : `${origin}/gem/${seg(gemId)}`;
    }
    const nb = notebookId ?? projectId;
    if (nb) return `${origin}/notebook/${seg(nb)}`;
    return conversationId ? `${origin}/app/${seg(conversationId)}` : `${origin}/app`;
  }
  if (site === 'flow') {
    const id = projectId ?? conversationId;
    return id ? `${origin}/project/${seg(id)}` : `${origin}/`;
  }
  if (site === 'flowmusic') {
    return conversationId ? `${origin}/session/${seg(conversationId)}` : `${origin}/`;
  }
  if (site === 'aistudio') {
    if (conversationId) return `${origin}/prompts/${seg(conversationId)}`;
    const model = 'model' in params ? params.model : undefined;
    // A music model id redirects to `/new_music?model=<id>` on its own.
    return model
      ? `${origin}/prompts/new_chat?model=${encodeURIComponent(model)}`
      : `${origin}/prompts/new_chat`;
  }
  // notebooklm
  const nb = notebookId ?? projectId ?? conversationId;
  return nb ? `${origin}/notebook/${seg(nb)}` : `${origin}/`;
}

export function isSitePageUrl(url: string | undefined, site: BridgeSite): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return (
      parsed.protocol === 'https:' &&
      !parsed.port &&
      bridgeSiteMeta(site).hostnames.includes(parsed.hostname.toLowerCase())
    );
  } catch {
    return false;
  }
}

export function isAnyBridgePageUrl(url: string | undefined): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return (
      parsed.protocol === 'https:' && !parsed.port && bridgeSiteForHost(parsed.hostname) !== null
    );
  } catch {
    return false;
  }
}

export function isChatGptPageUrl(url: string | undefined): boolean {
  return isSitePageUrl(url, 'chatgpt');
}

/** Our own content script in the top frame of a bridge tab (optionally restricted to `site`). */
export function isBridgeContentSender(
  sender: chrome.runtime.MessageSender,
  site?: BridgeSite,
): boolean {
  const url = sender.tab?.url ?? sender.url;
  return (
    sender.id === chrome.runtime.id &&
    sender.frameId === 0 &&
    typeof sender.tab?.id === 'number' &&
    (site ? isSitePageUrl(url, site) : isAnyBridgePageUrl(url))
  );
}

/** The sender is the document that holds the task (tab, nonce, documentId, and site). */
export function senderIsHolder(
  sender: chrome.runtime.MessageSender,
  docNonce: unknown,
  holder: Partial<ContentHolder>,
  site: BridgeSite = 'chatgpt',
): boolean {
  if (!isBridgeContentSender(sender, site)) return false;
  if (holder.tabId === undefined || sender.tab?.id !== holder.tabId) return false;
  if (typeof docNonce !== 'string' || docNonce !== holder.docNonce) return false;
  const documentId = (sender as { documentId?: string }).documentId;
  return !holder.documentId || !documentId || holder.documentId === documentId;
}

export interface BridgeTabs {
  open(
    jobId: string,
    url: string,
    active: boolean,
    options?: { readonly parallel?: boolean; readonly site?: BridgeSite },
  ): Promise<number>;
  close(tabId: number): Promise<boolean>;
  exists(tabId: number): Promise<boolean>;
  isFrozen(tabId: number): Promise<boolean>;
  send(holder: ContentHolder, message: unknown): Promise<unknown>;
  requestHello(tabId: number): Promise<void>;
  acceptHello(
    sender: chrome.runtime.MessageSender,
    docNonce: string,
  ): Promise<{ previous: BridgeTabRecord; current: BridgeTabRecord } | null>;
}

export function createBridgeTabs(deps: {
  readonly store: BridgeTaskStore;
  readonly api: TabsApi;
  readonly now?: () => number;
}): BridgeTabs {
  const now = deps.now ?? (() => Date.now());
  const { store, api } = deps;
  const tabOf = async (tabId: number) => {
    try {
      return await api.get(tabId);
    } catch {
      return undefined;
    }
  };

  return {
    open: async (jobId, url, active, options) => {
      const tab = await api.create({ url, active });
      if (typeof tab?.id !== 'number') throw new Error('The browser did not open a tab.');
      await store.setTab(
        {
          tabId: tab.id,
          jobId,
          openedAt: now(),
          ...(options?.site ? { site: options.site } : {}),
        },
        options,
      );
      return tab.id;
    },
    close: async (tabId) => {
      await store.clearTab(tabId);
      if (!(await tabOf(tabId))) return false;
      try {
        await api.remove(tabId);
        return true;
      } catch {
        return false;
      }
    },
    exists: async (tabId) => (await tabOf(tabId)) !== undefined,
    isFrozen: async (tabId) => (await tabOf(tabId))?.frozen === true,
    send: (holder, message) =>
      api.sendMessage(
        holder.tabId,
        message,
        holder.documentId ? { documentId: holder.documentId } : undefined,
      ),
    requestHello: async (tabId) => {
      try {
        await api.sendMessage(tabId, { type: 'gv.bridge.hello.request' });
      } catch {
        // Not loaded yet: its own hello follows once the bridge mounts.
      }
    },
    acceptHello: async (sender, docNonce) => {
      const tabId = sender.tab?.id;
      if (tabId === undefined) return null;
      const previous = await store.getTab(tabId);
      if (!previous) return null;
      if (!isBridgeContentSender(sender, resolveBridgeSite(previous.site))) return null;
      const documentId = (sender as { documentId?: string }).documentId;
      const { docNonce: _oldNonce, documentId: _oldDocumentId, ...tabState } = previous;
      const current: BridgeTabRecord = {
        ...tabState,
        docNonce,
        ...(documentId ? { documentId } : {}),
      };
      await store.setTab(current);
      return { previous, current };
    },
  };
}
