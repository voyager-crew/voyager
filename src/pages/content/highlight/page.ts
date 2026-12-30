import type { HighlightAccountScope, HighlightPlatform } from '@/core/types/highlight';

import type { PageIdentity } from '../selectionToolbar/pageIdentity';

export interface HighlightTurnDom {
  turnId: string;
  userElement: HTMLElement;
  assistantHost: HTMLElement;
  assistantRoot: HTMLElement;
  /** Every content root in the reply, `assistantRoot` first; a highlight may live in any of them. */
  assistantRoots: HTMLElement[];
  /** The site is still writing this reply: marks wait until it stops replacing the text. */
  streaming?: boolean;
}

export interface HighlightSelectionContext extends HighlightTurnDom {
  conversationId: string;
  conversationUrl: string;
  conversationTitle?: string;
}

/** Finds a page's replies and names them the way saved highlights do. */
export interface HighlightTurns {
  collect(): HighlightTurnDom[];
  find(turnId: string): HighlightTurnDom | null;
  /** The current id of a saved turn id, or null when it cannot be trusted. */
  resolveStoredId(turnId: string): string | null;
  /** The saved form of a mounted reply's id, or null when it is only a position. */
  resolveMountedId(turnId: string): string | null;
  /**
   * The ids of the replies in the DOM, read cheaply. On a site that unmounts replies out of view
   * most saved highlights have no reply to go to, and this avoids reading the whole thread for them.
   */
  mountedIds?(): ReadonlySet<string>;
}

/** What differs between the sites that run saved highlights. */
export interface HighlightPage {
  readonly platform: HighlightPlatform;
  readonly turns: HighlightTurns;
  /** Whether saved highlights can be drawn on this site's timeline. */
  readonly timelineMarkers: boolean;
  /** Failures appear as a toast, not only for screen readers. */
  readonly showsFailures: boolean;
  /** Attributes whose changes can move, replace or finish a reply. */
  readonly observedAttributes: readonly string[];
  /** A reply's nodes now belong to another reply, so its marks must be placed again. */
  replacesReply(record: MutationRecord): boolean;
  /** Runs when a chat is entered and after its relevant mutations, with or without highlights. */
  onPageChange?(): void;
  /** Whether a mutation can change where highlights go. */
  isRelevant(record: MutationRecord): boolean;
  /** The route highlights reload on. Read on every page change, so it never touches the DOM. */
  routeKey(): string;
  /** The chat and account shown now. */
  identity(): PageIdentity;
  conversationId(): string;
  selectionContext(range: Range): HighlightSelectionContext | null;
  /** The storage scope of the account in `identity`, or null when it names none. */
  resolveScope(identity: PageIdentity): Promise<HighlightAccountScope | null>;
  /** Calls back on an account change that leaves the conversation DOM alone. */
  watchAccount?(onChange: () => void): () => void;
}
