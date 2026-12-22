import { createGeminiMountedRead } from '@/core/gemini/conversationTurns';
import {
  geminiUserTurnSelectors,
  readGeminiPromptPreferences,
} from '@/core/gemini/promptSelectors';
import {
  getBundledGeminiTurnView,
  getGeminiTurnView,
  resolveGeminiTurnOperation,
  type GeminiTurnView,
} from '@/core/gemini/selectors';
import { acceptsGeminiTurnView } from '@/core/gemini/turnIntegrity';
import { REACT_TURN_ID_ATTRIBUTE } from '@/core/gemini/turnPairs';
import {
  getGeminiTurnSelectors,
  getGeminiUserTurnObserverScope,
} from '@/core/gemini/turnSelectors';
import { isRenderedNode } from '@/core/utils/renderedElements';
import type { TimelineTurnSource, TimelineTurnSnapshot } from '@/features/timeline/TimelineAdapter';
import type { TimelineMarker } from '@/features/timeline/types';

import { nativeHealthReporter } from '../nativeHealth';
import { hasRenderedConversationContent } from '../nativeHealth/pageEvidence';
import { TimelineTurns } from './TimelineTurns';
import { changesPromptVisibility, addsSiblingMain, visibilityAttributes } from './turnMutations';

interface TurnSelection {
  readonly view: GeminiTurnView;
  readonly selector: string;
  readonly root: HTMLElement;
  /** Attribute-based layouts initially watch a single parent inside this visible thread. */
  readonly conversation: HTMLElement;
}

// Observe above the scrollport so replacing it is visible even on React pages
// without a main landmark. The active transcript still bounds every read.
function observationRoot(conversation: HTMLElement): HTMLElement {
  return conversation.closest<HTMLElement>('main') ?? conversation.ownerDocument.body;
}

function readRoot({ root, conversation }: TurnSelection): HTMLElement {
  return root.contains(conversation) ? conversation : root;
}

export class GeminiTimelineTurnSource implements TimelineTurnSource {
  constructor(private readonly reportHealth = true) {}
  readonly navigation = 'mounted';
  readonly text = new TimelineTurns();
  private selection: TurnSelection | null = null;
  private userOverride = '';
  private autoDetected = '';
  private observer: MutationObserver | null = null;
  private visibility = new WeakMap<Element, boolean>();

  get root(): HTMLElement | null {
    return this.selection?.root ?? null;
  }
  get anchor(): HTMLElement | null {
    if (!this.selection) return null;
    const { conversation, selector, root } = this.selection;
    const mounted = createGeminiMountedRead(!!this.userOverride);
    return mounted.first(conversation, selector) ?? (mounted.accepts(root) ? root : null);
  }
  count(): number {
    if (!this.selection) return 0;
    const { value: selection } = resolveGeminiTurnOperation(
      (view) => this.select(view),
      (candidate) => this.acceptsSelection(candidate),
    );
    this.acceptSelection(selection);
    // Count the whole active conversation. A new sibling outside a narrow
    // observer is what tells the navigation engine it needs to refresh.
    // MCP approval presses have no marker, so they must not look like new turns.
    const mounted = createGeminiMountedRead(!!this.userOverride).prompts(
      selection.conversation,
      selection.selector,
    ).length;
    return Math.max(0, mounted - this.text.approvalCount);
  }
  read(previous: TimelineMarker[]): TimelineTurnSnapshot {
    if (!this.selection) return { mountedCount: 0, markers: [] };
    const { value: accepted } = resolveGeminiTurnOperation(
      (view) => {
        const selection = this.select(view);
        const visibility = new WeakMap<Element, boolean>();
        const mounted = createGeminiMountedRead(!!this.userOverride, (node) => {
          const rendered = isRenderedNode(node);
          visibility.set(node, rendered);
          return rendered;
        });
        return {
          selection,
          visibility,
          plan: this.text.plan(readRoot(selection), selection.selector, previous, view, mounted),
        };
      },
      // A window of only MCP approval presses has turns but no markers.
      ({ selection, plan }) => plan.ids.length > 0 && this.acceptsSelection(selection),
    );
    this.acceptSelection(accepted.selection);
    this.visibility = accepted.visibility;
    const { mountedCount } = accepted.plan;
    if (this.reportHealth) this.reportPresence(mountedCount);
    return { mountedCount, markers: this.text.commit(accepted.plan) };
  }

  // A pending health probe can outlive the whole transcript. Keep its closures
  // out of read(), whose selector operation captures the previous markers.
  private reportPresence(mountedCount: number): void {
    if (mountedCount) nativeHealthReporter.reportFound('timeline');
    else
      nativeHealthReporter.reportMissing('timeline', {
        route: 'conversation',
        recheck: () =>
          !!this.selection &&
          !!createGeminiMountedRead(!!this.userOverride).first(
            readRoot(this.selection),
            this.selection.selector,
          ),
        expected: () => hasRenderedConversationContent(),
      });
  }
  refresh(): boolean {
    if (!this.selection) return false;
    const { value: selection } = resolveGeminiTurnOperation(
      (view) => this.select(view, true),
      (candidate) => this.acceptsSelection(candidate),
    );
    if (
      !createGeminiMountedRead(!!this.userOverride).first(readRoot(selection), selection.selector)
    ) {
      // The independent timestamp collector can be waiting for the first turn
      // in a new main. Retire both the old root and its preview observer now.
      const active = createGeminiMountedRead();
      if (!active.accepts(this.selection.conversation) || !active.accepts(this.selection.root))
        this.acceptSelection(selection);
      return false;
    }
    this.acceptSelection(selection);
    return true;
  }
  changesPromptVisibility(record: MutationRecord): boolean {
    return !!this.root && changesPromptVisibility(record, this.root, this.visibility);
  }

  lastReplyText(): string | undefined {
    return this.text.lastReplyText();
  }
  observe(callback: MutationCallback, onLastReply?: () => void): MutationObserver {
    this.observer?.disconnect();
    const observer = new MutationObserver((records, owner) => {
      const root = this.root;
      if (this.observer !== owner || !root) return;
      if (onLastReply && this.text.onlyLastReplyTextChanged(records)) {
        onLastReply();
        return;
      }
      if (
        !root.isConnected ||
        records.some((record) =>
          record.type === 'attributes'
            ? // A React reply can get its id with no other change to the page.
              record.attributeName === REACT_TURN_ID_ATTRIBUTE
              ? root.contains(record.target)
              : this.changesPromptVisibility(record)
            : root.contains(record.target) || addsSiblingMain(record, root),
        )
      ) {
        callback(records, owner);
      }
    });
    this.observer = observer;
    this.text.onPreviewChange = (lastOnly) => {
      if (lastOnly && onLastReply) onLastReply();
      else callback([], observer);
    };
    this.observeRoot();
    return this.observer;
  }
  private observeRoot(): void {
    const root = this.root;
    if (!root || !this.observer) return;
    this.observer.disconnect();
    const options = {
      childList: true,
      attributeFilter: [...visibilityAttributes, REACT_TURN_ID_ATTRIBUTE],
      attributeOldValue: true,
    };
    this.observer.observe(root, { ...options, subtree: true });
    // Gemini can replace main or its shell without a route change. Watch
    // direct children along that path, not every subtree on the page.
    for (let parent = root.parentElement; parent; parent = parent.parentElement) {
      this.observer.observe(parent, options);
    }
  }
  stop(): void {
    this.observer?.disconnect();
    this.observer = null;
    this.text.onPreviewChange = undefined;
    this.text.observePreviews(null);
    this.selection = null;
    if (this.reportHealth) nativeHealthReporter.withdraw('timeline');
  }

  private candidates(view: GeminiTurnView): string[] {
    return geminiUserTurnSelectors(
      view,
      { override: this.userOverride, auto: this.autoDetected },
      'observer',
    );
  }

  private findFirst(view: GeminiTurnView): TurnSelection | null {
    // First match wins, so the leading turn.user selector must also match an image-only prompt.
    const candidates = this.candidates(view);
    const mounted = createGeminiMountedRead(!!this.userOverride);
    const conversation = mounted.root(candidates);
    for (const selector of candidates) {
      const element = mounted.first(conversation, selector);
      if (!element) continue;
      const broad =
        // Online fallback can move outside the first turn's parent; keep the engine's root stable.
        getGeminiTurnView().remoteKeys.has('turn.user') ||
        selector === this.userOverride ||
        getGeminiUserTurnObserverScope(selector) === 'conversation';
      const root = broad ? observationRoot(conversation) : element.parentElement;
      if (root) return { view, selector, root, conversation };
    }
    return null;
  }

  private emptySelection(view: GeminiTurnView): TurnSelection {
    const conversation = createGeminiMountedRead(!!this.userOverride).root(this.candidates(view));
    return {
      view,
      conversation,
      selector: getGeminiTurnSelectors('turn.user', view).join(','),
      root: observationRoot(conversation),
    };
  }

  private select(view: GeminiTurnView, broad = false): TurnSelection {
    const current = this.selection;
    const mounted = createGeminiMountedRead(!!this.userOverride);
    if (current) {
      const bundled = !getGeminiTurnView().remoteKeys.has('turn.user');
      const active = mounted.accepts(current.conversation);
      if (active && (bundled || current.view === view)) {
        // Latch the bundled selector even when temporarily empty. Refresh can
        // widen the observation root without scanning every turn on each token.
        const root = broad ? observationRoot(current.conversation) : current.root;
        if (bundled && !broad && mounted.accepts(root)) return { ...current, view };
        if (mounted.first(broad ? current.conversation : readRoot(current), current.selector))
          return { ...current, view, root };
        if (bundled) {
          const conversation = mounted.root(this.candidates(view));
          return { ...current, view, root: observationRoot(conversation), conversation };
        }
      } else if (!active && bundled) {
        // A new window may be a different frontend. Keep joined startup
        // selectors when still valid, otherwise discover its actual turn shape.
        const conversation = mounted.root(this.candidates(view));
        if (mounted.first(conversation, current.selector))
          return { ...current, view, root: observationRoot(conversation), conversation };
      }
    }
    const next = this.findFirst(view) ?? this.emptySelection(view);
    return broad ? { ...next, root: observationRoot(next.conversation) } : next;
  }

  private acceptsSelection(selection: TurnSelection): boolean {
    return (
      !!createGeminiMountedRead(!!this.userOverride).first(
        readRoot(selection),
        selection.selector,
      ) &&
      (selection.selector === this.userOverride ||
        acceptsGeminiTurnView(selection.view, document, [selection.selector]))
    );
  }

  private acceptSelection(selection: TurnSelection): void {
    const changedRoot = this.root !== selection.root;
    this.text.observePreviews(readRoot(selection));
    this.selection = selection;
    if (changedRoot) this.observeRoot();
  }

  private waitForTurn(signal: AbortSignal): Promise<TurnSelection | null> {
    const find = () =>
      resolveGeminiTurnOperation(
        (view) => this.findFirst(view),
        (selection) => selection !== null && this.acceptsSelection(selection),
      ).value;
    const found = find();
    if (found || signal.aborted) return Promise.resolve(found);
    return new Promise((resolve) => {
      const finish = (result: TurnSelection | null) => {
        observer.disconnect();
        clearTimeout(timer);
        signal.removeEventListener('abort', onAbort);
        resolve(result);
      };
      const observer = new MutationObserver(() => {
        const result = find();
        if (result) finish(result);
      });
      const onAbort = () => finish(null);
      const timer = window.setTimeout(() => finish(null), 4000);
      observer.observe(document.body, { childList: true, subtree: true });
      signal.addEventListener('abort', onAbort, { once: true });
    });
  }

  async initialize(signal: AbortSignal): Promise<boolean> {
    const { override, auto } = readGeminiPromptPreferences();
    this.userOverride = override;
    this.autoDetected = auto;
    const found = await this.waitForTurn(signal);
    if (signal.aborted) return false;
    if (!found) {
      this.acceptSelection(this.emptySelection(getBundledGeminiTurnView()));
      return true;
    }
    this.acceptSelection(found);
    if (!this.userOverride && !found.view.remoteKeys.has('turn.user')) {
      try {
        localStorage.setItem('geminiTimelineUserTurnSelectorAuto', found.selector);
      } catch {}
    }
    if (this.userOverride && found.selector !== this.userOverride) {
      try {
        localStorage.removeItem('geminiTimelineUserTurnSelector');
      } catch {}
      this.userOverride = '';
    }
    return true;
  }
}
