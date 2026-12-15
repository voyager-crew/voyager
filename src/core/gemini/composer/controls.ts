import { isEditable } from '@/core/services/composer/find';
import {
  isSendActionButton,
  isUnavailableSendControl,
  isUpdateActionButton,
} from '@/core/services/composer/sendButton';
import { hasPendingComposerUpload } from '@/core/services/composer/sendGuards';
import {
  isRendered,
  isVisuallyVisible,
  isVoyagerUiElement,
  queryAll,
} from '@/core/utils/renderedElements';

import { hasGeminiBoundaryConflict } from '../domBoundary';
import { getBundledGeminiSelectorView } from '../selectors';
import { findGeminiChatInput } from './inputs';
import { hasVoyagerOwner, OTHER_OWNER } from './ownedInput';
import { findGeminiSendButton } from './send';

// Outer composer container that encloses both the editor and its send/action buttons.
// Exclude `.text-input-field` here: it wraps only the editor, so `field.closest(OUTER_ROOT)`
// would stop too early and miss sibling send buttons inside `.input-area` / `.input-area-container`.
const OUTER_ROOT = [
  '.input-area-container',
  'input-area-v2',
  'input-area',
  '.input-area',
  'input-container',
  '[data-chat-composer-dock]',
  'project-chat-window',
].join(', ');
const DIALOG = 'dialog, [role="dialog"], [role="alertdialog"], [role="menu"]';

function nativeControl(element: HTMLElement): boolean {
  return (
    isRendered(element) &&
    !hasVoyagerOwner(element) &&
    !element.closest('[id^="gv-"]') &&
    !element.closest('.initial-input-area, .initial-input-area-container') &&
    !element.closest(OTHER_OWNER) &&
    !hasGeminiBoundaryConflict(element, element.closest(OUTER_ROOT), DIALOG)
  );
}

export function findGeminiComposerField(doc: Document = document): HTMLElement | null {
  const field = findGeminiChatInput({ doc });
  if (field && nativeControl(field)) return field;
  // Preserve the visible Quill fallback without reusing an unproved online candidate.
  const selectors = [
    '.ql-editor[role="textbox"]',
    ...getBundledGeminiSelectorView().profiles['composer.candidates'],
  ];
  for (const selector of selectors) {
    const match = queryAll<HTMLElement>(doc, selector).find(
      (el) => isEditable(el) && nativeControl(el),
    );
    if (match) return match;
  }
  return null;
}

export function geminiComposerRootOf(field: HTMLElement): HTMLElement {
  const wrapper = getBundledGeminiSelectorView().profiles['inputCollapse.wrapper'].join(', ');
  return (
    field.closest<HTMLElement>(OUTER_ROOT) ??
    field.closest<HTMLElement>(wrapper) ??
    field.parentElement ??
    field
  );
}

export function isGeminiComposerElement(target: Element): boolean {
  const wrapper = getBundledGeminiSelectorView().profiles['inputCollapse.wrapper'].join(', ');
  return (
    !!target.closest(OUTER_ROOT + ', ' + wrapper) ||
    target.matches('.ql-editor, [contenteditable="true"], textarea')
  );
}

export function findGeminiSendControl(field: HTMLElement): HTMLElement | null {
  if (!nativeControl(field)) return null;
  const root = geminiComposerRootOf(field);
  if (hasPendingComposerUpload(root)) return null;
  const button = findGeminiSendButton(field);
  if (
    button &&
    nativeControl(button) &&
    !(button instanceof HTMLButtonElement && isUpdateActionButton(button))
  )
    return button;
  const local = queryAll<HTMLButtonElement>(root, 'button').filter(
    (btn) =>
      nativeControl(btn) &&
      !isUpdateActionButton(btn) &&
      (isSendActionButton(btn) || !!btn.closest('.send-button.submit')),
  );
  if (local.length)
    return local.length === 1 && !isUnavailableSendControl(local[0]) ? local[0] : null;
  // Some Quill layouts place the button outside the field. A second editor, a
  // stopped send or another form makes the detached control ambiguous.
  const doc = field.ownerDocument;
  const external = queryAll<HTMLButtonElement>(
    doc,
    'button[aria-label="发送"], button[aria-label="Send message"], button.send-button',
  ).filter(
    (btn) =>
      nativeControl(btn) &&
      !isVoyagerUiElement(btn) &&
      isVisuallyVisible(btn) &&
      !btn.closest(OUTER_ROOT + ', form'),
  );
  if (external.length !== 1 || isUnavailableSendControl(external[0])) return null;
  const another = queryAll<HTMLElement>(
    doc,
    getBundledGeminiSelectorView().profiles['composer.candidates'].join(', '),
  ).some((editor) => editor !== field && isEditable(editor) && nativeControl(editor));
  return another ? null : external[0];
}

export function isGeminiStopButton(el: Element): boolean {
  const label = [
    el.getAttribute('aria-label'),
    el.getAttribute('mattooltip'),
    el.getAttribute('title'),
    el.textContent,
  ]
    .filter(Boolean)
    .join(' ');
  if (/\bstop\b|停止/i.test(label) || el.closest('.send-button.stop')) return true;
  const icon = el.querySelector('mat-icon');
  const iconName = (icon?.getAttribute('fonticon') ?? icon?.textContent ?? '').trim().toLowerCase();
  return iconName === 'stop' || iconName === 'stop_circle';
}

export function hasGeminiStopControl(doc: Document = document): boolean {
  const field = findGeminiComposerField(doc);
  const root = field ? geminiComposerRootOf(field) : doc;
  const visibleStop = (btn: HTMLElement) =>
    isGeminiStopButton(btn) && nativeControl(btn) && isVisuallyVisible(btn);
  return (
    queryAll<HTMLElement>(root, 'button, .send-button.stop').some(visibleStop) ||
    queryAll<HTMLElement>(doc, '.send-button.stop button').some(visibleStop)
  );
}
