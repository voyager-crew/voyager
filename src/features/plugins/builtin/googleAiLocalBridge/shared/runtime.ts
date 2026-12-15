import { logger } from '@/core/services/LoggerService';
import { getVoyagerBuildTarget } from '@/core/utils/browser';
import { isExtensionContextInvalidatedError } from '@/core/utils/extensionContext';
import { isUserEvent } from '@/core/utils/userEvent';
import type { BlobChunkReader } from '@/features/bridge/page/blobBytes';
import {
  type RuntimeSend,
  createBlobChunkReader,
  createBlobWriter,
} from '@/features/bridge/page/blobRelay';
import type { BlobWriter } from '@/features/bridge/page/blobUpload';
import { getDocNonce, isOwnDocNonce } from '@/features/bridge/page/docIdentity';
import {
  type ChallengeKind,
  GRANT_MARGIN_MS,
  type OpContext,
  type OpEnvironment,
  OpFailure,
  OpTermination,
  createSiteOpContext,
  defaultSiteOpEnvironment,
} from '@/features/bridge/page/opContext';
import type { Defer, PageWakeSubscribe } from '@/features/bridge/page/wake';
import {
  type BridgeTask,
  type OpParamsMap,
  type OpResultMap,
  type ValidatedBridgeTask,
  bridgeError,
  isOpName,
  supportsOpVersion,
  validateOpParams,
  validateOpResult,
} from '@/features/bridge/protocol';
import type { BridgeSite } from '@/features/bridge/protocol';
import {
  type BridgeGrant,
  type BridgeLeaseProbeReply,
  type BridgeOpCancelReply,
  type BridgeOpOutcome,
  type BridgeOpStartAck,
  isBridgeMessageType,
  taskNeedsLease,
} from '@/features/bridge/runtimeMessages';
import { type PageHandledOp, type SitePageOp, isPageTask } from '@/features/bridge/siteOperations';
/**
 * Shared page-side bridge runtime for Google AI sites (`gemini`, `flow`,
 * `flowmusic`, `notebooklm`, `aistudio`). Owns document-lifetime `chrome.runtime`
 * messaging, `gv.bridge.hello` handshake, `op.start` / `op.progress` / `op.done`
 * / `op.cancel` / `lease.probe`, user-input tracking, detach grace period, and
 * chunked blob reader/writer relays.
 */
import { observeBridge } from '@/features/conversation/health';
import type { PluginScope } from '@/features/plugins/runtime/pluginScope';
import type { SiteAdapter, PluginSettings } from '@/features/plugins/types';

import { type MediaFetcher, createMediaFetcher } from './blobRelay';

export const DETACH_GRACE_MS = 3_000;
const OUTCOME_CACHE_SIZE = 16;
const CANCELLED_MEMORY = 16;
const DONE_RETRY_DELAYS_MS = [1_000, 3_000] as const;
const USER_INPUT_EVENTS = ['keydown', 'beforeinput', 'paste', 'drop', 'pointerdown'] as const;

export interface ComposerActivity {
  hadRecentUserInput(ms: number): boolean;
}

export interface SiteOpContext {
  readonly ctx: OpContext;
  readonly adapter: SiteAdapter | null;
  readonly activity: ComposerActivity;
  readonly readChunk: BlobChunkReader;
  readonly blobWriter: BlobWriter;
  readonly fetchMedia: MediaFetcher;
}

export type { PageHandledOp } from '@/features/bridge/siteOperations';

export type SiteHandlersFor<S extends BridgeSite> = Required<Pick<SiteOpHandlers, SitePageOp<S>>>;

export type SiteOpHandlers = {
  readonly [K in PageHandledOp]?: (
    context: SiteOpContext,
    params: OpParamsMap[K],
  ) => Promise<OpResultMap[K]>;
};

export interface SiteBridgeConfig {
  readonly siteLabel: string;
  readonly handlers: SiteOpHandlers;
  readonly isComposerInput?: (target: Element, adapter: SiteAdapter | null) => boolean;
  readonly sameRoute?: (allowedRoutes: ReadonlySet<string>, pathname: string) => boolean;
  readonly detectChallenge?: () => ChallengeKind | null;
  readonly subscribe?: PageWakeSubscribe;
}

export interface BridgeRuntime {
  attach(adapter: SiteAdapter | null): void;
  detach(): void;
  abort(taskId: string, reason?: string): boolean;
  handleOpStart(task: BridgeTask, grant: BridgeGrant): BridgeOpStartAck;
  handleLeaseProbe(leaseId: string): BridgeLeaseProbeReply;
  readonly runningTaskId: string | null;
  readonly attached: boolean;
}

export interface GoogleAiBridgeRuntimeOptions {
  readonly send?: RuntimeSend;
  readonly env?: OpEnvironment;
  readonly now?: () => number;
  readonly defer?: Defer;
  readonly listen?: boolean;
}

interface RunningOp {
  readonly taskId: string;
  readonly ctx: OpContext;
  readonly interactive: boolean;
  readonly leaseId?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readGrant(raw: unknown): BridgeGrant | null {
  if (!isRecord(raw)) return null;
  const { docNonce, deadline, leaseId } = raw;
  if (typeof docNonce !== 'string' || typeof deadline !== 'number' || !Number.isFinite(deadline)) {
    return null;
  }
  if (leaseId !== undefined && typeof leaseId !== 'string') return null;
  return leaseId === undefined ? { docNonce, deadline } : { docNonce, deadline, leaseId };
}

function readTask(raw: unknown): BridgeTask | null {
  if (!isRecord(raw)) return null;
  const { taskId, jobId, op, opVersion, deadlineMs, issuedAt } = raw;
  if (typeof taskId !== 'string' || !taskId || typeof jobId !== 'string' || !isOpName(op)) {
    return null;
  }
  if (typeof opVersion !== 'number' || typeof deadlineMs !== 'number') return null;
  if (typeof issuedAt !== 'number') return null;
  return { taskId, jobId, op, opVersion, params: raw.params, deadlineMs, issuedAt };
}

function withWakes(op: string, data: unknown, ctx: OpContext, hidden: boolean): unknown {
  const wakes = ctx.wakes();
  if (isRecord(data) && isRecord(data.evidence)) {
    return { ...data, evidence: { ...data.evidence, wakes, hidden } };
  }
  logger.debug('Google AI local bridge op wakes', { op, wakes, hidden });
  return data;
}

function outcomeOf(error: unknown): BridgeOpOutcome {
  if (error instanceof OpFailure || error instanceof OpTermination) {
    return { ok: false, error: error.error };
  }
  logger.warn('Google AI local bridge op threw', { error: String(error) });
  return { ok: false, error: bridgeError('unverified', 'The op stopped on an unexpected error.') };
}

export function createGoogleAiBridgeRuntime(
  config: SiteBridgeConfig,
  options: GoogleAiBridgeRuntimeOptions = {},
): BridgeRuntime {
  const now = options.now ?? Date.now;
  const env =
    options.env ?? defaultSiteOpEnvironment(config.detectChallenge ?? (() => null), options.defer);
  const send: RuntimeSend =
    options.send ?? ((message) => chrome.runtime.sendMessage(message) as Promise<unknown>);

  let adapter: SiteAdapter | null = null;
  let attached = false;
  let detachTimer: ReturnType<typeof setTimeout> | null = null;
  let documentListenersInstalled = false;
  let running: RunningOp | null = null;
  let lastUserInputAt = Number.NEGATIVE_INFINITY;
  let ownEditDepth = 0;
  const outcomes = new Map<string, BridgeOpOutcome>();
  const cancelled = new Set<string>();

  const withOwnEdit = <T>(fn: () => T): T => {
    ownEditDepth += 1;
    try {
      return fn();
    } finally {
      ownEditDepth -= 1;
    }
  };

  const activity: ComposerActivity = {
    hadRecentUserInput: (ms) => now() - lastUserInputAt < ms,
  };

  const deliver = async (message: Record<string, unknown>, retry: boolean): Promise<void> => {
    const delays = retry ? DONE_RETRY_DELAYS_MS : [];
    for (let attempt = 0; ; attempt += 1) {
      try {
        await send(message);
        return;
      } catch (error) {
        if (isExtensionContextInvalidatedError(error) || attempt >= delays.length) return;
        await new Promise((resolve) => setTimeout(resolve, delays[attempt]));
      }
    }
  };

  const execute = <K extends PageHandledOp>(
    ctx: OpContext,
    task: { readonly op: K; readonly params: OpParamsMap[K]; readonly taskId: string },
    snapshot: SiteAdapter | null,
  ): Promise<unknown> => {
    const handler = config.handlers[task.op];
    if (!handler) {
      ctx.fail('unsupported-op', `${config.siteLabel} does not support ${task.op}.`);
    }
    return handler(
      {
        ctx,
        adapter: snapshot,
        activity,
        readChunk: createBlobChunkReader(send, task.taskId),
        blobWriter: createBlobWriter(send, task.taskId),
        fetchMedia: createMediaFetcher(send, task.taskId),
      },
      task.params,
    );
  };

  const finish = (taskId: string, outcome: BridgeOpOutcome): void => {
    outcomes.set(taskId, outcome);
    for (const oldest of outcomes.keys()) {
      if (outcomes.size <= OUTCOME_CACHE_SIZE) break;
      outcomes.delete(oldest);
    }
    void deliver({ type: 'gv.bridge.op.done', taskId, docNonce: getDocNonce(), outcome }, true);
  };

  const run = async (task: BridgeTask, grant: BridgeGrant): Promise<void> => {
    const interactive = taskNeedsLease(task.op, task.params);
    const ctx = createSiteOpContext({
      taskId: task.taskId,
      op: task.op,
      grant,
      interactive,
      env,
      siteLabel: config.siteLabel,
      subscribe: config.subscribe,
      sameRoute: config.sameRoute,
      withOwnEdit,
      onProgress: (progress) =>
        void deliver(
          { type: 'gv.bridge.op.progress', taskId: task.taskId, docNonce: getDocNonce(), progress },
          false,
        ),
    });
    running = { taskId: task.taskId, ctx, interactive, leaseId: grant.leaseId };
    const noteBridge = observeBridge(adapter?.id, task.op);
    let outcome: BridgeOpOutcome;
    try {
      if (!supportsOpVersion(task.op, task.opVersion)) {
        return ctx.fail(
          'unsupported-op',
          `Version ${task.opVersion} of ${task.op} is not supported.`,
        );
      }
      const params = validateOpParams(task.op, task.params);
      if (!params.ok)
        return ctx.fail('bad-request', 'Invalid op params.', { issues: params.issues });
      const validated = { ...task, params: params.value } as ValidatedBridgeTask;
      if (!isPageTask(validated)) {
        return ctx.fail('unsupported-op', `${config.siteLabel} does not support ${task.op}.`);
      }
      const data = withWakes(task.op, await execute(ctx, validated, adapter), ctx, env.isHidden());
      const checked = validateOpResult(task.op, data);
      outcome = checked.ok
        ? { ok: true, data: checked.value }
        : {
            ok: false,
            error: bridgeError('unverified', 'The page result did not match the protocol.', {
              issues: checked.issues,
            }),
          };
    } catch (error) {
      outcome = outcomeOf(error);
      logger.debug('Google AI local bridge op wakes', { op: task.op, wakes: ctx.wakes() });
    } finally {
      ctx.dispose();
      if (running?.ctx === ctx) running = null;
    }
    noteBridge(outcome);
    finish(task.taskId, outcome);
  };

  const noteUserInput = (event: Event): void => {
    if (ownEditDepth > 0 || !isUserEvent(event) || !(event.target instanceof Element)) return;
    if (config.isComposerInput?.(event.target, adapter)) {
      lastUserInputAt = now();
    }
  };

  const onMessage = (
    message: unknown,
    sender: chrome.runtime.MessageSender,
    sendResponse: (response: unknown) => void,
  ): boolean => {
    if (!isRecord(message) || !isBridgeMessageType(message.type)) return false;
    if (sender.id !== chrome.runtime.id || sender.tab) return false;
    if (message.type === 'gv.bridge.op.start') {
      const task = readTask(message.task);
      const grant = readGrant(message.grant);
      if (!task || !grant) {
        logger.warn('Google AI local bridge ignored malformed op.start');
        return false;
      }
      sendResponse(runtime.handleOpStart(task, grant));
    } else if (message.type === 'gv.bridge.lease.probe' && typeof message.leaseId === 'string') {
      sendResponse(runtime.handleLeaseProbe(message.leaseId));
    } else if (message.type === 'gv.bridge.op.cancel' && typeof message.taskId === 'string') {
      const reason = typeof message.reason === 'string' ? message.reason : 'cancelled';
      runtime.abort(message.taskId, reason);
      const reply: BridgeOpCancelReply = { stopped: true };
      sendResponse(reply);
    } else if (message.type === 'gv.bridge.hello.request') {
      if (attached) void deliver({ type: 'gv.bridge.hello', docNonce: getDocNonce() }, false);
      sendResponse({ attached });
    }
    return false;
  };

  const installDocumentListeners = (): void => {
    if (documentListenersInstalled) return;
    documentListenersInstalled = true;
    for (const type of USER_INPUT_EVENTS) document.addEventListener(type, noteUserInput, true);
    if (options.listen !== false) chrome.runtime?.onMessage?.addListener(onMessage);
  };

  const runtime: BridgeRuntime = {
    get runningTaskId() {
      return running?.taskId ?? null;
    },
    get attached() {
      return attached;
    },
    attach(next) {
      if (detachTimer !== null) clearTimeout(detachTimer);
      detachTimer = null;
      adapter = next;
      attached = true;
      installDocumentListeners();
      void deliver({ type: 'gv.bridge.hello', docNonce: getDocNonce() }, false);
    },
    detach() {
      attached = false;
      if (running?.interactive) {
        running.ctx.terminate('cancelled', 'The bridge plugin was remounted.', {
          reason: 'adapter-reloaded',
        });
      }
      if (detachTimer !== null) clearTimeout(detachTimer);
      detachTimer = setTimeout(() => {
        detachTimer = null;
        if (attached) return;
        running?.ctx.terminate('bridge-disabled', 'The Local Bridge plugin was turned off.');
      }, DETACH_GRACE_MS);
    },
    abort(taskId, reason = 'cancelled') {
      cancelled.add(taskId);
      for (const oldest of cancelled) {
        if (cancelled.size <= CANCELLED_MEMORY) break;
        cancelled.delete(oldest);
      }
      if (running?.taskId !== taskId) return false;
      running.ctx.terminate('cancelled', 'The task was cancelled.', { reason });
      return true;
    },
    handleOpStart(task, grant) {
      if (!isOwnDocNonce(grant.docNonce)) return { accepted: false, reason: 'doc-mismatch' };
      if (running?.taskId === task.taskId) return { accepted: true };
      if (cancelled.has(task.taskId)) return { accepted: false, reason: 'cancelled' };
      const known = outcomes.get(task.taskId);
      if (known) {
        finish(task.taskId, known);
        return { accepted: true };
      }
      if (!attached) return { accepted: false, reason: 'not-attached' };
      if (running) return { accepted: false, reason: 'busy' };
      void run(task, grant);
      return { accepted: true };
    },
    handleLeaseProbe(leaseId) {
      if (!running || running.leaseId !== leaseId) return { stopped: true };
      if (running.ctx.pageEventsEnded || running.ctx.signal.aborted) return { stopped: true };
      if (now() >= running.ctx.grant.deadline - GRANT_MARGIN_MS) {
        running.ctx.terminate('timeout', 'The page lease expired.', { reason: 'lease-expired' });
        return { stopped: true };
      }
      return { stopped: false };
    },
  };

  return runtime;
}

/** Create a document-lifetime plugin activator backed by `createGoogleAiBridgeRuntime`. */
export function createSiteBridgeActivator(
  scopeKey: string,
  config: SiteBridgeConfig,
): (scope: PluginScope, adapter: SiteAdapter | null) => void {
  let singleton: BridgeRuntime | null = null;
  return (scope, adapter) => {
    if (getVoyagerBuildTarget() === 'safari') return;
    scope.effect(() => {
      singleton ??= createGoogleAiBridgeRuntime(config);
      singleton.attach(adapter);
      return () => singleton?.detach();
    }, scopeKey);
  };
}

/** A lazy native registration owns one document-lifetime runtime for just its site. */
export function createNativeBridgeActivator(scopeKey: string, config: SiteBridgeConfig) {
  const activate = createSiteBridgeActivator(scopeKey, config);
  return (
    scope: PluginScope,
    _settings: PluginSettings = {},
    adapter: SiteAdapter | null = null,
  ): void => activate(scope, adapter);
}
