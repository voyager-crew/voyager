/**
 * Site-neutral page-side execution context for Google AI Local Bridge ops.
 * Reuses `chatgptLocalBridge`'s `OpContext` contract, `OpFailure`/`OpTermination`
 * classes, and `wake.ts` event-driven wait engine without ChatGPT-specific routes.
 */
import { insertIntoComposer } from '@/core/services/composer';
import { hasValidExtensionContext } from '@/core/utils/extensionContext';
import { type ErrorCode, type OpName, bridgeError } from '@/features/bridge/protocol';
import type { BridgeGrant } from '@/features/bridge/runtimeMessages';

import type { ChallengeKind } from '../../chatgptLocalBridge/challengeGuard';
import {
  GRANT_MARGIN_MS,
  type OpContext,
  type OpEnvironment,
  OpFailure,
  OpTermination,
} from '../../chatgptLocalBridge/opContext';
import {
  type Defer,
  type PageWakeSubscribe,
  createChannelDefer,
  createWaker,
} from '../../chatgptLocalBridge/wake';

export { GRANT_MARGIN_MS, OpFailure, OpTermination };
export type { ChallengeKind, OpContext, OpEnvironment };

export interface SiteOpContextOptions {
  readonly taskId: string;
  readonly op: OpName;
  readonly grant: BridgeGrant;
  readonly interactive: boolean;
  readonly env: OpEnvironment;
  readonly siteLabel: string;
  readonly subscribe?: PageWakeSubscribe;
  readonly onProgress?: (event: Readonly<Record<string, unknown>>) => void;
  readonly sameRoute?: (allowedRoutes: ReadonlySet<string>, pathname: string) => boolean;
}

const pageDefer = createChannelDefer();

export function defaultSiteOpEnvironment(
  challenge: () => ChallengeKind | null = () => null,
  defer: Defer = pageDefer,
): OpEnvironment {
  return {
    now: Date.now,
    isHidden: () => document.visibilityState === 'hidden',
    challenge,
    hasExtensionContext: hasValidExtensionContext,
    pathname: () => location.pathname,
    defer,
  };
}

/** Remaining usable budget under the current grant, capped at `capMs`. */
export function budgetRemaining(ctx: OpContext, capMs: number): number {
  return Math.max(0, Math.min(capMs, ctx.grant.deadline - GRANT_MARGIN_MS - ctx.now()));
}

export function createSiteOpContext(options: SiteOpContextOptions): OpContext {
  const { env, grant, interactive, siteLabel } = options;
  const controller = new AbortController();
  const allowedRoutes = new Set([env.pathname()]);
  let terminated: ReturnType<typeof bridgeError> | null = null;
  let pageEventsEnded = false;
  const waker = createWaker({
    now: env.now,
    defer: env.defer ?? pageDefer,
    signal: controller.signal,
    subscribe: options.subscribe,
  });

  const terminate = (
    code: ErrorCode,
    message: string,
    details?: Readonly<Record<string, unknown>>,
  ): void => {
    if (terminated) return;
    terminated = bridgeError(code, message, details);
    controller.abort(new OpTermination(terminated));
  };

  const stopped = (): never => {
    throw new OpTermination(terminated ?? bridgeError('cancelled', 'The op was stopped.'));
  };

  const guard = (): void => {
    if (controller.signal.aborted) stopped();
    if (pageEventsEnded) {
      terminate('cancelled', 'The op already ended its page events.', { reason: 'events-ended' });
      stopped();
    }
    if (interactive) {
      if (!grant.leaseId) {
        terminate('cancelled', 'No page lease was granted for this op.', { reason: 'no-lease' });
        stopped();
      }
      if (env.now() >= grant.deadline - GRANT_MARGIN_MS) {
        terminate('timeout', 'The page lease expired.', { reason: 'lease-expired' });
        stopped();
      }
    }
    const challenge = env.challenge();
    if (challenge) {
      terminate(challenge, `${siteLabel} is asking the person to act on this page.`);
      stopped();
    }
    const pathname = env.pathname();
    const routeAllowed =
      allowedRoutes.has(pathname) || options.sameRoute?.(allowedRoutes, pathname) === true;
    if (!routeAllowed) {
      terminate('cancelled', 'The page left the route the op started on.', {
        reason: 'route-changed',
      });
      stopped();
    }
    if (!env.hasExtensionContext()) {
      terminate('extension-reloaded', 'The extension was reloaded.');
      stopped();
    }
  };

  const sleep = (ms: number): Promise<void> =>
    new Promise<void>((resolve, reject) => {
      const { signal } = controller;
      if (signal.aborted) {
        reject(signal.reason);
        return;
      }
      const onAbort = (): void => {
        clearTimeout(timer);
        reject(signal.reason);
      };
      const timer = setTimeout(() => {
        signal.removeEventListener('abort', onAbort);
        resolve();
      }, ms);
      signal.addEventListener('abort', onAbort, { once: true });
    });

  return {
    taskId: options.taskId,
    op: options.op,
    signal: controller.signal,
    interactive,
    grant,
    now: env.now,
    get terminated() {
      return terminated;
    },
    get pageEventsEnded() {
      return pageEventsEnded;
    },
    guard,
    dispatch(target, event) {
      guard();
      return target.dispatchEvent(event);
    },
    click(element) {
      guard();
      element.click();
    },
    insertText(field, text) {
      guard();
      return insertIntoComposer(field, text, 'append');
    },
    clearText(field) {
      guard();
      return insertIntoComposer(field, '', 'replace');
    },
    endPageEvents() {
      pageEventsEnded = true;
    },
    allowRoute(pathname) {
      allowedRoutes.add(pathname);
    },
    sleep,
    waitFor: (probe, waitOptions) => waker.wait(probe, waitOptions),
    wakes: () => waker.counts(),
    dispose: () => waker.dispose(),
    fail(code, message, details) {
      if (controller.signal.aborted) stopped();
      throw new OpFailure(bridgeError(code, message, details));
    },
    terminate,
    progress(event) {
      if (!controller.signal.aborted) options.onProgress?.(event);
    },
  };
}
