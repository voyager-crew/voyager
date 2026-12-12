import { throwIfExportCancelled } from './exportCancellation';

type Fingerprint = {
  signature: string;
  count: number;
};

function hashString(input: string): string {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

export function computeConversationFingerprint(
  root: ParentNode,
  selectors: string[],
  maxSamples = DEFAULT_OPTIONS.maxSamples,
): Fingerprint {
  const selector = selectors.join(',');
  if (!selector) return { signature: '', count: 0 };
  const texts: string[] = [];
  let count = 0;
  for (const node of root.querySelectorAll(selector)) {
    if (node.parentElement?.closest(selector)) continue;
    count++;
    if (texts.length >= maxSamples) continue;
    const text = node.textContent?.replace(/\s+/g, ' ').trim();
    if (text) texts.push(text);
  }
  return { signature: hashString(texts.join('|')), count };
}

export type WaitForConversationChangeOptions = {
  signal?: AbortSignal;
  timeoutMs: number;
  idleMs: number;
  minWaitMs: number;
  pollIntervalMs: number;
  maxSamples: number;
  /** The host is still fetching or rendering more history: an unchanged page is not final yet. */
  isLoading?: () => boolean;
  /** Upper bound while `isLoading` holds, so a lost signal cannot stall the export. */
  loadTimeoutMs?: number;
};

export type WaitForConversationChangeResult = {
  changed: boolean;
  fingerprint: Fingerprint;
};

const DEFAULT_OPTIONS: WaitForConversationChangeOptions = {
  timeoutMs: 12000,
  idleMs: 320,
  minWaitMs: 700,
  pollIntervalMs: 90,
  maxSamples: 10,
};

export async function waitForConversationFingerprintChangeOrTimeout(
  root: ParentNode,
  selectors: string[],
  before: Fingerprint,
  options?: Partial<WaitForConversationChangeOptions>,
): Promise<WaitForConversationChangeResult> {
  const opt: WaitForConversationChangeOptions = { ...DEFAULT_OPTIONS, ...options };
  throwIfExportCancelled(opt.signal);
  const selector = selectors.join(',');

  const start = Date.now();
  let lastMutationAt = Date.now();
  let sawMutation = false;
  let lastFingerprint = before;
  let stableSince: number | null = null;

  const observer =
    selector && root instanceof Node
      ? new MutationObserver(() => {
          sawMutation = true;
          lastMutationAt = Date.now();
        })
      : null;

  if (observer) {
    try {
      observer.observe(root, { childList: true, subtree: true, characterData: true });
    } catch {
      // ignore
    }
  }

  const sleep = (ms: number) =>
    new Promise<void>((resolve) => {
      setTimeout(resolve, ms);
    });

  const isLoading = () => opt.isLoading?.() === true;
  const hardDeadline = start + Math.max(opt.timeoutMs, opt.loadTimeoutMs ?? opt.timeoutMs);
  let deadline = start + opt.timeoutMs;

  try {
    while (Date.now() < deadline) {
      await sleep(opt.pollIntervalMs);
      throwIfExportCancelled(opt.signal);
      // The timeout counts from the last load seen, so a page that took long still gets time to render.
      if (isLoading()) {
        deadline = Math.min(hardDeadline, Math.max(deadline, Date.now() + opt.timeoutMs));
      }

      const fp = computeConversationFingerprint(root, selectors, opt.maxSamples);
      const changed = fp.signature !== before.signature || fp.count !== before.count;

      if (fp.signature !== lastFingerprint.signature || fp.count !== lastFingerprint.count) {
        lastFingerprint = fp;
        stableSince = null;
      } else if (stableSince === null) {
        stableSince = Date.now();
      }

      const metMinWait = Date.now() - start >= opt.minWaitMs;
      const stableEnough = stableSince !== null && Date.now() - stableSince >= opt.idleMs;

      // No change vs "before": once the fingerprint stays stable for an idle window, proceed quickly.
      // A page still in flight is not "no change": on a slow link it lands seconds later.
      if (!changed) {
        if (metMinWait && stableEnough && !isLoading()) {
          return { changed: false, fingerprint: fp };
        }
        continue;
      }

      const idleEnough = Date.now() - lastMutationAt >= opt.idleMs;
      if ((sawMutation && idleEnough) || stableEnough) {
        return { changed: true, fingerprint: fp };
      }
    }

    return {
      changed: false,
      fingerprint: computeConversationFingerprint(root, selectors, opt.maxSamples),
    };
  } finally {
    observer?.disconnect();
  }
}
