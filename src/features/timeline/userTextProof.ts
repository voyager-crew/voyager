import { hasVoyagerOwner } from '@/core/gemini/composer/ownedInput';
import {
  getGeminiSelectorView,
  getBundledGeminiSelectorView,
  type GeminiSelectorView,
} from '@/core/gemini/selectors';
import { acceptsGeminiTurnView, readGeminiTurnCollection } from '@/core/gemini/turnIntegrity';
import { getBundledSiteSelectorView, getSiteSelectorView } from '@/core/selectors';
import { guardedChatgptSemanticSelector } from '@/core/selectors/chatgptSemantics';
import { hasForeignPageOwner } from '@/core/selectors/pageProofBoundary';

/** Attachment names are metadata, never independent evidence of the authored prompt. */
export const USER_TEXT_ATTACHMENT_PREVIEW = 'user-query-file-preview';

/** Preserve every authored line even when its original text wrapper disappears. */
export function isCompleteUserText(candidate: string, reference: string): boolean {
  const normalize = (text: string) => text.replace(/\s+/g, ' ').trim();
  const actual = normalize(candidate);
  const expected = normalize(reference);
  if (!actual) return false;
  return actual === expected;
}

export function ownsTimelineUserText(element: HTMLElement, site: string): boolean {
  const doc = element.ownerDocument;
  if (
    hasVoyagerOwner(element) ||
    hasForeignPageOwner(element, 'form, [role="dialog"], [role="alertdialog"], dialog') ||
    element.closest('[contenteditable]:not([contenteditable="false"]), input, textarea, select')
  )
    return false;
  if (site === 'gemini') {
    const view = getGeminiSelectorView();
    const accepted = acceptsGeminiTurnView(view, doc) ? view : getBundledGeminiSelectorView();
    return readGeminiTurnCollection(accepted, doc, true).users.some(
      (turn) => turn === element || turn.contains(element),
    );
  }
  const selector =
    site === 'chatgpt'
      ? guardedChatgptSemanticSelector('userTurn', getSiteSelectorView(site), doc)
      : getBundledSiteSelectorView(site).profiles.userTurn?.join(',');
  return !!selector && !!element.closest(selector);
}

function firstList(root: ParentNode, selectors: readonly string[]): HTMLElement[] {
  for (const selector of selectors) {
    const nodes = Array.from(root.querySelectorAll<HTMLElement>(selector));
    if (nodes.length > 0) return nodes;
  }
  return [];
}

function geminiAuthoredText(bubble: HTMLElement): string {
  const walker = bubble.ownerDocument.createTreeWalker(bubble, NodeFilter.SHOW_TEXT);
  let text = '';
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!node.parentElement?.closest(USER_TEXT_ATTACHMENT_PREVIEW)) text += node.textContent ?? '';
  }
  return text;
}

export function readVerifiedGeminiSentLines(
  bubble: HTMLElement,
  selected: GeminiSelectorView = getGeminiSelectorView(),
): HTMLElement[] {
  const bundledLines = firstList(
    bubble,
    getBundledGeminiSelectorView().profiles['sentChips.lines'],
  );
  let lines = bundledLines;
  if (selected.remoteKeys.has('sentChips.lines')) {
    const remote = firstList(bubble, selected.profiles['sentChips.lines']);
    const text = remote.map((node) => node.textContent ?? '').join(' ');
    const reference = bundledLines.length
      ? bundledLines.map((node) => node.textContent ?? '').join(' ')
      : geminiAuthoredText(bubble);
    // Partial lines and filenames must not label a different saved prompt as the sent text.
    if (
      remote.length &&
      isCompleteUserText(text, reference) &&
      remote.every(
        (node) =>
          !node.closest('model-response, [contenteditable="true"], input, textarea, button'),
      )
    )
      lines = remote;
  }
  return lines;
}

/** Native text without attachment metadata is the fallback when no text wrapper survives. */
export function readVerifiedGeminiSentText(bubble: HTMLElement): string {
  const lines = readVerifiedGeminiSentLines(bubble);
  return lines.length
    ? lines.map((line) => line.textContent ?? '').join(' ')
    : geminiAuthoredText(bubble);
}
