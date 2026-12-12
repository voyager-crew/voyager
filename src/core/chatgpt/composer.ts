import { hasVoyagerOwner } from '@/core/gemini/composer/ownedInput';
import { getSiteSelectorView, pageSemanticSelector } from '@/core/selectors';
import { findComposer, isEditable } from '@/core/services/composer/find';
import { hasSiteComposerForeignOwner } from '@/core/services/composer/siteInputReads';
import { isRendered, queryAll } from '@/core/utils/renderedElements';
import type { SiteAdapter } from '@/features/plugins/types';

import { chatgptPageData, chatgptSite as site } from './siteData';

// Legacy form ownership is broader than the semantic adapter and keeps the original OFF read.
const BUNDLED_ROOT = chatgptPageData.composerRootFallback;
const BUNDLED_SEND = site.selectors.sendButton;
// Protocol boundaries remain packaged: a remote candidate cannot turn a reply/editor/dialog into input.
const FOREIGN_INPUT =
  '[role="dialog"], [role="alertdialog"], [data-turn-key], [data-message-author-role], [data-chatgpt-selection-message-id]';

/** Closest composer owner, retaining legacy forms and the original event/field's ownership. */
export function chatgptComposerRootOf(
  field: Element,
  adapter?: SiteAdapter | null,
): HTMLElement | null {
  const selector = pageSemanticSelector(adapter ?? site, 'composerRoot', field.ownerDocument);
  if (!selector || selector === site.selectors.composerRoot) {
    return field.closest<HTMLElement>(BUNDLED_ROOT);
  }
  const bundled = field.closest<HTMLElement>(BUNDLED_ROOT);
  try {
    // The semantic read already proved one root around the original editor and submit.
    return field.closest<HTMLElement>(selector) ?? bundled;
  } catch {
    return bundled;
  }
}

/** A repaired editor cannot borrow bundled owners after another member of its remote group fails. */
function acceptsRepairedComposerGroup(
  field: HTMLElement,
  root: HTMLElement,
  submit: HTMLButtonElement,
  adapter?: SiteAdapter | null,
): boolean {
  if (submit.form !== root) return false;
  const source = adapter ?? site;
  const send = pageSemanticSelector(source, 'sendButton', field.ownerDocument);
  try {
    // The native form is already proved above; send aliases must still identify its submit.
    if (send && send !== BUNDLED_SEND) {
      const controls = Array.from(field.ownerDocument.querySelectorAll(send));
      if (controls.length !== 1 || controls[0] !== submit) return false;
    }
    return true;
  } catch {
    return false;
  }
}

/** Pure composer read: compare with the independent ordered legacy read before returning a target. */
export function resolveChatgptComposer(
  bundledRead: () => HTMLElement | null,
  adapter?: SiteAdapter | null,
  doc: Document = document,
): HTMLElement | null {
  const selector = pageSemanticSelector(adapter ?? site, 'composer', doc);
  if (!selector || selector === site.selectors.composer) return bundledRead();
  const bundled = bundledRead();
  const candidate = findComposer(selector, { doc });
  if (!candidate || candidate.closest(FOREIGN_INPUT) || hasVoyagerOwner(candidate)) return bundled;
  if (bundled) return candidate === bundled ? candidate : bundled;
  const root = chatgptComposerRootOf(candidate);
  if (!root || !isEditable(candidate)) return bundled;
  // A profile/settings form can also have one editor and Submit; only a known chat owner proves repair.
  if (
    candidate.closest(site.selectors.composerRoot) !== root &&
    !root.matches(chatgptPageData.composerNativeRoot)
  )
    return bundled;
  const fields = Array.from(
    root.querySelectorAll<HTMLElement>(chatgptPageData.composerNativeEditable),
  ).filter(isEditable);
  const submits = root.querySelectorAll<HTMLButtonElement>(chatgptPageData.submit);
  return fields.length === 1 &&
    fields[0] === candidate &&
    submits.length === 1 &&
    acceptsRepairedComposerGroup(candidate, root, submits[0], adapter)
    ? candidate
    : bundled;
}

/** The supplied field owns the send; a remote document query cannot send another composer's draft. */
export function resolveChatgptSend(
  field: HTMLElement,
  adapter: SiteAdapter | null,
  bundledRead: () => HTMLButtonElement | null,
): HTMLButtonElement | null {
  const selector = pageSemanticSelector(adapter ?? site, 'sendButton', field.ownerDocument);
  if (!selector || selector === BUNDLED_SEND) return bundledRead();
  const bundled = bundledRead();
  try {
    const found = Array.from(field.ownerDocument.querySelectorAll<HTMLButtonElement>(selector));
    const root = chatgptComposerRootOf(field);
    if (found.length !== 1 || !(found[0] instanceof HTMLButtonElement)) return bundled;
    const candidate = found[0];
    if (!root || !root.contains(candidate) || candidate.form !== field.closest('form'))
      return bundled;
    if (bundled) return candidate === bundled ? candidate : bundled;
    // Native form semantics identify the original field's only submit control independently.
    const native = Array.from(root.querySelectorAll<HTMLButtonElement>(chatgptPageData.submit));
    return native.length === 1 && native[0] === candidate ? candidate : bundled;
  } catch {
    return bundled;
  }
}

/** Ordered legacy fallbacks; current semantic controls are in ChatGPT's site adapter. */
export const CHATGPT_COMPOSER_SELECTORS = [
  ...chatgptPageData.composerCandidates,
  site.selectors.composer,
];
export const CHATGPT_GENERIC_COMPOSER_SELECTOR = chatgptPageData.genericComposer;
export const CHATGPT_SEND_CONTROL_SELECTOR = chatgptPageData.sendControls.join(',');
export const CHATGPT_COMPOSER_SELECTOR = [
  ...CHATGPT_COMPOSER_SELECTORS,
  CHATGPT_GENERIC_COMPOSER_SELECTOR,
].join(',');

/**
 * Whether a composer candidate can take input: rendered (ChatGPT keeps the
 * page it leaves, composer and draft included, under a `display: none`
 * ancestor), not hidden from assistive tech and not disabled.
 */
function isUsableComposer(candidate: HTMLElement): boolean {
  return (
    isRendered(candidate) &&
    !hasSiteComposerForeignOwner('chatgpt', candidate) &&
    !candidate.matches('[hidden], [aria-hidden="true"], [aria-disabled="true"]') &&
    !candidate.closest('[hidden], [inert], [aria-hidden="true"]')
  );
}

/**
 * The last usable candidate with a size, else the last usable one: a
 * zero-size rect then only means no layout yet, never a hidden page's composer.
 */
export function pickComposer(candidates: readonly HTMLElement[]): HTMLElement | null {
  const usable = candidates.filter(isUsableComposer);
  for (let index = usable.length - 1; index >= 0; index -= 1) {
    const rect = usable[index].getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) return usable[index];
  }
  return usable[usable.length - 1] || null;
}

// Selector priority keeps an unrelated editor from outranking the real composer.
function readBundledComposer(doc: Document): HTMLElement | null {
  for (const selector of CHATGPT_COMPOSER_SELECTORS) {
    const candidate = pickComposer(Array.from(doc.querySelectorAll<HTMLElement>(selector)));
    if (candidate) return candidate;
  }

  return pickComposer(
    Array.from(doc.querySelectorAll<HTMLElement>(CHATGPT_GENERIC_COMPOSER_SELECTOR)).filter(
      (candidate) => chatgptComposerRootOf(candidate)?.querySelector(CHATGPT_SEND_CONTROL_SELECTOR),
    ),
  );
}

export function currentComposer(doc: Document = document): HTMLElement | null {
  return resolveChatgptComposer(() => readBundledComposer(doc), null, doc);
}

const SUBMIT_SELECTOR = chatgptPageData.submit;

export function findComposerField(
  adapter: SiteAdapter | null = null,
  doc: Document = document,
): HTMLElement | null {
  // OFF keeps the baseline adapter-first read, including its original fallback order.
  if (getSiteSelectorView('chatgpt').semanticSource === 'adapter')
    return (
      findComposer(adapter ?? site, { doc }) ?? findComposer(CHATGPT_COMPOSER_SELECTOR, { doc })
    );
  return resolveChatgptComposer(
    () => findComposer(site, { doc }) ?? findComposer(CHATGPT_COMPOSER_SELECTOR, { doc }),
    adapter,
    doc,
  );
}

export function composerFormOf(field: HTMLElement): HTMLElement {
  return chatgptComposerRootOf(field) ?? field.parentElement ?? field;
}

export function isEnabledButton(button: HTMLButtonElement): boolean {
  return !button.disabled && button.getAttribute('aria-disabled') !== 'true';
}

/** The composer form's own submit button, unique; the site data and older test ids as fallbacks. */
function findFallbackSendButton(
  field: HTMLElement,
  adapter: Pick<SiteAdapter, 'selectors'> = site,
): HTMLButtonElement | null {
  const form = field.closest('form');
  const own = queryAll<HTMLButtonElement>(composerFormOf(field), SUBMIT_SELECTOR).filter(
    (button) => button.form === form && isRendered(button),
  );
  if (own.length === 1) return own[0];
  if (own.length > 1) return null;
  for (const selector of [adapter.selectors.sendButton, CHATGPT_SEND_CONTROL_SELECTOR]) {
    if (!selector) continue;
    const found = queryAll<HTMLButtonElement>(field.ownerDocument, selector).filter(
      (candidate) =>
        isRendered(candidate) &&
        (candidate.form === form || (candidate.form === null && adapter !== site)),
    );
    if (found.length === 1 && found[0] instanceof HTMLButtonElement) return found[0];
  }
  return null;
}

export function findSendButton(
  field: HTMLElement,
  adapter: SiteAdapter | null,
): HTMLButtonElement | null {
  // The baseline tries the field's own submit before the cached adapter's fallback control.
  if (getSiteSelectorView('chatgpt').semanticSource === 'adapter')
    return findFallbackSendButton(field, adapter ?? site);
  return resolveChatgptSend(field, adapter, () => findFallbackSendButton(field));
}

const LEGACY_STOP_SELECTOR = '[data-testid="stop-button"]';
// Only a hint, for a reply that is already streaming in view: labels follow the UI language.
// "停止" is measured; the English forms and the test id are the earlier DOM's.
const STOP_LABEL = /^(?:stop(?: streaming| generating)?|停止(?:生成)?)$/i;

export function hasStopLabel(button: HTMLButtonElement): boolean {
  if (button.matches(LEGACY_STOP_SELECTOR)) return true;
  return STOP_LABEL.test((button.getAttribute('aria-label') ?? '').replace(/\s+/g, ' ').trim());
}

export function isStopButton(button: HTMLButtonElement): boolean {
  if (hasStopLabel(button)) return true;
  // Work mode's 选择项目 / 文件 buttons also draw inline svgs, but carry visible text.
  return (
    button.type === 'button' &&
    !!button.querySelector('svg') &&
    !button.querySelector('use') &&
    button.textContent?.trim() === ''
  );
}

export function hasStopControl(
  adapter: SiteAdapter | null = null,
  doc: Document = document,
): boolean {
  const field = findComposerField(adapter, doc);
  return !!field && composerShowsStop(field, adapter);
}

export function composerShowsStop(field: HTMLElement, adapter: SiteAdapter | null = null): boolean {
  const root = chatgptComposerRootOf(field, adapter);
  return (
    !!root &&
    Array.from(root.querySelectorAll('button')).some(
      (button) => isRendered(button) && isStopButton(button),
    )
  );
}

/** Read-only probes can run before layout. The Bridge keeps its strict, laid-out field check. */
export function activeComposer(doc: Document): HTMLElement | null {
  const field = findComposerField(null, doc) ?? currentComposer(doc);
  return field && isEditable(field) && !hasSiteComposerForeignOwner('chatgpt', field)
    ? field
    : null;
}
