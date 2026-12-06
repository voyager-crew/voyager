import type { PromptQuery, TokenPrompt } from './slashComposerText';

export interface PromptPlacements {
  /** Replaces the slash query with `prompt`. False when the query can no longer be located. */
  place: (query: PromptQuery, prompt: TokenPrompt, hideInputValue: boolean) => boolean;
  /** Whether `input` holds a placed prompt that must be expanded before sending. */
  has: (input: HTMLElement) => boolean;
  /** Records the selection an edit is about to replace; call on `beforeinput`. */
  noteEdit: (input: HTMLElement) => void;
  /** Brings the records and markers in line with the composer; call on `input`. */
  afterInput: (input: HTMLElement) => void;
  /** Forgets the prompts the current selection covers. True when there were any. */
  removeSelected: (input: HTMLElement) => boolean;
  /**
   * Deletes the placed prompt (or its trailing spacer) right before the caret
   * as one unit. True when Backspace was handled and the caller must cancel it.
   */
  backspace: (input: HTMLElement) => boolean;
  /** Replaces every placed prompt in `input` with its body. */
  expandForSend: (input: HTMLElement) => void;
  /** Mirrors a selection over placed prompts onto the composer and markers. */
  syncSelection: () => void;
  /** Whether any composer currently holds overlay markers that need scroll repositioning. */
  hasMarkers: () => boolean;
  position: () => void;
  /** Expands every placed prompt and removes the marker layer. */
  destroy: () => void;
}
