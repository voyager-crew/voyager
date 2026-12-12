import { afterEach, beforeEach, vi } from 'vitest';
import browser from 'webextension-polyfill';

import { PluginScope } from '@/features/plugins/runtime/pluginScope';
import { installNativeEditingMock } from '@/tests/nativeEditing';

import { markHandoffPageActive } from '../handoff';
import type { HandoffDelivery } from '../handoffPlan';
import {
  CHATGPT_HANDOFF_GET_TAB_ID_MESSAGE,
  PENDING_HANDOFF_KEY,
  PENDING_HANDOFF_TAB_KEY,
} from '../storage';

export const storageState = new Map<string, unknown>();

vi.mock('webextension-polyfill', () => ({
  default: {
    storage: {
      local: {
        get: vi.fn(async (keys?: null | string | string[]) => {
          if (keys == null) return Object.fromEntries(storageState);
          const requested = Array.isArray(keys) ? keys : [keys];
          return Object.fromEntries(requested.map((key) => [key, storageState.get(key)]));
        }),
        remove: vi.fn(async (key: string | string[]) => {
          for (const item of Array.isArray(key) ? key : [key]) storageState.delete(item);
        }),
        set: vi.fn(async (items: Record<string, unknown>) => {
          for (const [key, value] of Object.entries(items)) storageState.set(key, value);
        }),
      },
    },
    runtime: {
      sendMessage: vi.fn(),
    },
  },
}));

const scopes: PluginScope[] = [];
let restoreNativeEditing: () => void;

beforeEach(() => {
  restoreNativeEditing = installNativeEditingMock();
  vi.mocked(browser.runtime.sendMessage).mockImplementation(async (message: unknown) =>
    typeof message === 'object' &&
    message &&
    'type' in message &&
    message.type === CHATGPT_HANDOFF_GET_TAB_ID_MESSAGE
      ? { ok: true, tabId: 42 }
      : { ok: true },
  );
});

export function currentPendingStorageKey(): string | null {
  const token = sessionStorage.getItem(PENDING_HANDOFF_TAB_KEY);
  return token ? `${PENDING_HANDOFF_KEY}:${token}` : null;
}

export function storedPending(): unknown {
  const key = currentPendingStorageKey();
  return key ? storageState.get(key) : undefined;
}

export function pendingEntryCount(): number {
  return [...storageState.keys()].filter((key) => key.startsWith(`${PENDING_HANDOFF_KEY}:`)).length;
}

export function seedPending(
  delivery: HandoffDelivery,
  storedAt = Date.now(),
  accountScope = 'route:default',
  draft?: string,
): void {
  const token = 'test-tab-token';
  sessionStorage.setItem(PENDING_HANDOFF_TAB_KEY, token);
  storageState.set(`${PENDING_HANDOFF_KEY}:${token}`, {
    delivery,
    storedAt,
    accountScope,
    tabId: 42,
    ...(draft ? { draft } : {}),
  });
}

export function createScope(): PluginScope {
  const scope = new PluginScope();
  scopes.push(scope);
  return scope;
}

export function addComposer(draft = ''): HTMLElement {
  const composer = document.createElement('div');
  composer.id = 'prompt-textarea';
  composer.contentEditable = 'true';
  composer.setAttribute('role', 'textbox');
  composer.textContent = draft;
  document.body.appendChild(composer);
  return composer;
}

export function addTemporaryExit(
  onReplacement?: (composer: HTMLElement) => void,
): () => HTMLElement | null {
  history.replaceState({}, '', '/?temporary-chat=true');
  let replacement: HTMLElement | null = null;
  const toggle = document.createElement('button');
  toggle.dataset.testid = 'temporary-chat-toggle';
  toggle.setAttribute('aria-label', 'Close temporary chat');
  toggle.addEventListener('click', () => {
    const oldComposer = document.querySelector<HTMLElement>('#prompt-textarea');
    history.replaceState({}, '', '/');
    toggle.remove();
    oldComposer?.remove();
    replacement = addComposer(oldComposer?.textContent || '');
    onReplacement?.(replacement);
  });
  document.body.appendChild(toggle);
  return () => replacement;
}

afterEach(async () => {
  await Promise.all(scopes.splice(0).map((scope) => scope.dispose()));
  document.body.replaceChildren();
  document.documentElement.removeAttribute('data-theme-account-id');
  document.documentElement.removeAttribute('data-theme-user-id');
  history.replaceState({}, '', '/');
  markHandoffPageActive();
  sessionStorage.clear();
  storageState.clear();
  vi.useRealTimers();
  restoreNativeEditing();
  vi.clearAllMocks();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
