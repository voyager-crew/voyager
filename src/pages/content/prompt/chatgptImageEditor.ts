import { chatgptSite } from '@/core/chatgpt/siteData';
import { hasVoyagerOwner } from '@/core/gemini/composer/voyagerOwner';
import { insertIntoComposer } from '@/core/services/composer';
import { isEditable } from '@/core/services/composer/find';
import { inputSiteId } from '@/core/services/composer/siteInputData';
import { isRendered, isVisuallyVisible } from '@/core/utils/renderedElements';

const DIALOG = 'dialog, [role="dialog"]';
const FIELD = 'textarea, [contenteditable="true"], [contenteditable="plaintext-only"]';

function fields(dialog: HTMLElement): HTMLElement[] {
  return Array.from(dialog.querySelectorAll<HTMLElement>(FIELD)).filter(
    (field) =>
      field.closest(DIALOG) === dialog &&
      !hasVoyagerOwner(field) &&
      isEditable(field) &&
      isVisuallyVisible(field),
  );
}

function hasEditorMedia(dialog: HTMLElement): boolean {
  if (
    dialog.matches('dialog:not([open]), [data-state="closed"]') ||
    dialog.closest('[inert]') ||
    !isRendered(dialog)
  )
    return false;
  // A chat settings dialog can contain both a profile picture and a biography.
  return Array.from(dialog.querySelectorAll('canvas, img')).some((node) => {
    if (node.closest(DIALOG) !== dialog || hasVoyagerOwner(node) || !isRendered(node)) return false;
    if (node instanceof HTMLCanvasElement) return true;
    const { width, height } = node.getBoundingClientRect();
    return Math.max(width, height) >= 160;
  });
}

/**
 * Native modal dialogs make the rest of the document inert. Portal dialogs can
 * also trap focus and disable outside clicks. Keep our existing controls inside
 * the editor without changing the host's pointer or accessibility settings.
 */
export function followChatGptImageEditor(
  ball: HTMLElement,
  panel: HTMLElement,
  closePanel: () => void,
) {
  if (inputSiteId() !== chatgptSite.id) return;
  let editor: HTMLElement | undefined;
  // The shell puts its hover controls just below the ball. In a different
  // stacking context their hit area can cover the ball as the pointer arrives.
  function move(host: HTMLElement) {
    const satellites = ball.nextElementSibling;
    host.append(ball, panel);
    if (satellites?.matches('.gv-ps-entry')) ball.after(satellites);
  }

  const observer = new MutationObserver(sync);
  function sync() {
    const dialogs = Array.from(document.querySelectorAll<HTMLElement>(DIALOG)).filter(
      (node) => !hasVoyagerOwner(node),
    );
    // A field may temporarily disappear while ChatGPT applies an edit.
    const next = dialogs
      .reverse()
      .find((dialog) => hasEditorMedia(dialog) && (dialog === editor || fields(dialog).length > 0));
    if (
      editor !== next ||
      (next && (ball.parentElement !== next || panel.parentElement !== next))
    ) {
      closePanel();
      editor = next;
      move(editor ?? document.body);
    }

    // Observe portal mounts and removals, not every streaming chat mutation.
    observer.disconnect();
    observer.observe(document.body, { childList: true });
    for (const dialog of dialogs) {
      observer.observe(dialog, {
        attributes: true,
        attributeFilter: ['open', 'hidden', 'inert', 'aria-hidden', 'data-state'],
        childList: true,
        subtree: !editor,
      });
      for (
        let parent = dialog.parentElement;
        parent && parent !== document.body;
        parent = parent.parentElement
      ) {
        observer.observe(parent, { childList: true });
      }
    }
  }
  function onEditorReady({ target }: Event) {
    if (!(target instanceof HTMLElement) || !target.matches(`dialog, img, ${FIELD}`)) return;
    const dialog = target.closest(DIALOG);
    if (dialog && (target === dialog || dialog !== editor) && !hasVoyagerOwner(target)) sync();
  }
  // The manager handles Escape on bubble. Reserve that key before the host
  // dismisses its modal, without consuming Escape once our panel is closed.
  function onEscape(event: KeyboardEvent) {
    if (editor && event.key === 'Escape' && !panel.classList.contains('gv-hidden')) {
      event.preventDefault();
    }
  }
  window.addEventListener('keydown', onEscape, true);
  document.addEventListener('focusin', onEditorReady);
  document.addEventListener('load', onEditorReady, true);
  document.addEventListener('toggle', onEditorReady, true);
  sync();
  return {
    // Undefined delegates to the normal composer. An ambiguous editor must
    // fall back to copy, never to the chat draft behind it.
    insert(text: string) {
      if (!editor) return undefined;
      if (!hasEditorMedia(editor)) return false;
      const targets = fields(editor);
      return targets.length === 1 && insertIntoComposer(targets[0], text, 'insertAtCursor');
    },
    destroy() {
      observer.disconnect();
      window.removeEventListener('keydown', onEscape, true);
      document.removeEventListener('focusin', onEditorReady);
      document.removeEventListener('load', onEditorReady, true);
      document.removeEventListener('toggle', onEditorReady, true);
      if (editor) move(document.body);
    },
  };
}
