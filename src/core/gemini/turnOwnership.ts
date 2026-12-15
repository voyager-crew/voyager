import { hasVoyagerOwner, VOYAGER_OWNER_CANDIDATES } from './composer/voyagerOwner';
import { GEMINI_NON_ANSWER_PANELS, GEMINI_PACKAGED_CONTENT } from './content/packaged';
import { hasGeminiBoundaryConflict } from './domBoundary';
import { GEMINI_EXCHANGE_OWNER, GEMINI_USER_TURN_HOSTS } from './turnOwners';

const EDITORS =
  'input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"], [role="combobox"]';
const REGIONS = 'form, dialog, [role="dialog"], [role="alertdialog"], [role="menu"]';

/** Transcript proof excludes copied conversations in editors, dialogs and Voyager previews. */
export function isOriginalGeminiTranscriptElement(element: Element): boolean {
  if (element.closest(EDITORS) || hasVoyagerOwner(element)) return false;
  return !hasGeminiBoundaryConflict(
    element,
    element.closest(`chat-window, ${GEMINI_EXCHANGE_OWNER}`),
    REGIONS,
  );
}

const EXCLUSIONS = [EDITORS, REGIONS, VOYAGER_OWNER_CANDIDATES, GEMINI_NON_ANSWER_PANELS].join(
  ', ',
);

/** Ordinary turns need one native ancestor query. A hit still needs the
 * original ownership proof for decorated controls and app-level landmarks. */
export function isGeminiTranscriptTurn(element: HTMLElement): boolean {
  return (
    !element.closest(EXCLUSIONS) ||
    (!element.closest(GEMINI_NON_ANSWER_PANELS) && isOriginalGeminiTranscriptElement(element))
  );
}

// Gemini pairs these displayed lines with a separate screen-reader copy.
// The exception only concerns the line itself, never a hidden ancestor.
export function isGeminiPromptLine(node: Element): boolean {
  return (
    node.matches(GEMINI_PACKAGED_CONTENT['export.userLinesFallback']) &&
    !!node.closest(GEMINI_USER_TURN_HOSTS)
  );
}
