import { GEMINI_ASSISTANT_TURN_HOSTS, GEMINI_USER_TURN_HOSTS } from '@/core/gemini/turnOwners';
import { isRenderedNode, togglesVisibility } from '@/core/utils/renderedElements';

export const visibilityAttributes = ['hidden', 'aria-hidden', 'style', 'class'];

// A CSS class can hide a cached conversation, but most class changes
// only affect focus or streaming decorations. Compare just the changed
// node with its state during the preceding transcript read.
export function changesPromptVisibility(
  record: MutationRecord,
  root: HTMLElement,
  visibility: WeakMap<Element, boolean>,
): boolean {
  const target = record.target;
  if (record.type !== 'attributes' || !(target instanceof Element)) return false;
  if (record.attributeName === 'class') {
    const before = visibility.get(target);
    if (before === undefined || target.closest(GEMINI_ASSISTANT_TURN_HOSTS)) return false;
    return before !== isRenderedNode(target);
  }
  if (!togglesVisibility(record) || target.closest(GEMINI_ASSISTANT_TURN_HOSTS)) return false;
  return (
    target.contains(root) ||
    (root.contains(target) &&
      (target.matches(GEMINI_USER_TURN_HOSTS) || !!target.querySelector(GEMINI_USER_TURN_HOSTS)))
  );
}

export function addsSiblingMain(record: MutationRecord, root: HTMLElement): boolean {
  return (
    record.type === 'childList' &&
    record.target.contains(root) &&
    Array.from(record.addedNodes).some(
      (node) => node instanceof Element && (node.matches('main') || node.querySelector('main')),
    )
  );
}
