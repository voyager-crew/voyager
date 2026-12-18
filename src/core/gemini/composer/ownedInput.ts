import { isEditable } from '@/core/services/composer/find';

import { hasGeminiBoundaryConflict } from '../domBoundary';
import { GEMINI_TURN_HOSTS } from '../turnOwners';
import { hasVoyagerOwner } from './voyagerOwner';

// Native ownership and Voyager's own decorations are packaged protocol, never remote aliases.
// The React frontend (#1113) docks its composer in `[data-chat-composer-dock]`.
/** Main-composer owners that hold the editor and its send/action buttons. */
export const MAIN_OUTER_OWNER =
  '.input-area, input-area, input-area-v2, input-container, [data-chat-composer-dock]';
/** Plus `.text-input-field`, which wraps only the editor. */
export const MAIN_OWNER = `.text-input-field, ${MAIN_OUTER_OWNER}`;
export const OTHER_OWNER = `.edit-container, .user-query-container.edit-mode, ${GEMINI_TURN_HOSTS}, [data-message-author-role], [data-gv-plugin]`;
export { hasVoyagerOwner } from './voyagerOwner';

/** Identity survives collapsing and HUD/token decoration; each owner retains its visibility policy. */
export function findOwnedGeminiMainInputs(doc: Document): HTMLElement[] {
  return Array.from(
    doc.querySelectorAll<HTMLElement>(
      'textarea, [contenteditable="true"], [contenteditable="plaintext-only"]',
    ),
  ).filter(
    (input) =>
      isEditable(input) &&
      input.closest(MAIN_OWNER) &&
      !input.closest(OTHER_OWNER) &&
      !hasGeminiBoundaryConflict(input, input.closest(MAIN_OWNER), 'dialog, [role="dialog"]') &&
      !hasVoyagerOwner(input),
  );
}
