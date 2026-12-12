import { nativeDomDecorations } from '@/core/services/NativeDomDecorationService';

const NATIVE_DECORATIONS = new Set([
  'gv-input-collapsed',
  'gv-input-collapse-processed',
  'gv-input-vim-hud-composer-mount',
  'gv-input-vim-hud-mount',
  'gv-input-vim-mode-insert',
  'gv-input-vim-mode-normal',
  'gv-input-vim-mode-visual',
  'gv-pm-slash-textarea-has-token',
  'gv-pm-slash-textarea-hide-value',
  'gv-pm-slash-prompt-only-selection',
  'gv-pm-slash-contenteditable-hide-value',
]);

export const VOYAGER_OWNER_CANDIDATES =
  '[data-gv-component], [data-gv-layer], [data-gv-plugin], [class*="gv-"]';

export function hasVoyagerOwner(input: Element, host?: Element): boolean {
  const doc = input.ownerDocument;
  // Most native turns have no candidate at all. Let the selector engine skip those ancestors.
  for (
    let node = input.closest(VOYAGER_OWNER_CANDIDATES);
    node;
    node = node.parentElement?.closest(VOYAGER_OWNER_CANDIDATES) ?? null
  ) {
    if (
      node === doc.body ||
      node === doc.documentElement ||
      (host?.contains(input) && node.contains(host))
    )
      break;
    if (
      node.hasAttribute('data-gv-component') ||
      node.hasAttribute('data-gv-layer') ||
      node.hasAttribute('data-gv-plugin')
    )
      return true;
    for (const name of node.classList) {
      if (
        name.startsWith('gv-') &&
        !NATIVE_DECORATIONS.has(name) &&
        !nativeDomDecorations.has(node, name)
      )
        return true;
    }
  }
  return false;
}
