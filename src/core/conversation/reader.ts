/** Observations of the active page. A reader is synchronous and read-only.
 * Take a new snapshot after a route change, a remount or a streamed update.
 * Stored ids and browser actions remain the responsibility of the feature. */
export interface ConversationIdentity {
  readonly siteId: string;
  /** Native, unprefixed id. Null on a draft or when identity is uncertain. */
  readonly conversationId: string | null;
  /** Opaque account scope. No raw email or page text. Null when unproved. */
  readonly accountKey: string | null;
}

export type ConversationMessage =
  | { readonly role: 'user'; readonly host: HTMLElement; readonly key: string | null }
  | {
      readonly role: 'assistant';
      readonly host: HTMLElement;
      readonly key: string | null;
      /** Only populated when ownership can be established in this snapshot. */
      readonly prompt: HTMLElement | null;
    };

export interface ConversationSnapshot {
  readonly identity: ConversationIdentity;
  readonly root: HTMLElement | null;
  /** Visible transcript hosts in DOM order, including orphaned or pending turns. */
  readonly messages: readonly ConversationMessage[];
  readonly generating: boolean;
}

export interface MessageContent {
  readonly body: HTMLElement;
  readonly text: string;
  readonly images: readonly HTMLImageElement[];
  readonly attachments: readonly HTMLElement[];
  readonly thoughts: readonly HTMLElement[];
}

export interface ConversationReader {
  readonly siteId: string;
  identity(): ConversationIdentity;
  read(): ConversationSnapshot;
  /** Expensive markup and media reads stay out of timeline and observer scans. */
  content(message: ConversationMessage): MessageContent;
  composer(): HTMLElement | null;
  sendButton(): HTMLElement | null;
  sidebar(): HTMLElement | null;
  /** Only the menu owned by this trigger. */
  menu(trigger: HTMLElement): HTMLElement | null;
}
