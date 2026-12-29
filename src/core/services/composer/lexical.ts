/**
 * Lexical composers (Kimi's, and Gemini's React frontend): the editor keeps its
 * own document and reverts DOM changes it did not make. `execCommand` fires no
 * `beforeinput`, so a native insert that opens new blocks (the blank line
 * before a quote) lands in nodes Lexical drops, and the composer is left as it
 * was.
 */

/** Lexical marks its root element; nothing else on a host page carries this. */
export function isLexicalComposer(field: HTMLElement): boolean {
  return field.matches('[data-lexical-editor="true"]');
}

function compactText(value: string): string {
  return value.replace(/\s+/g, '');
}

/** Whether the editor gained `text`; a blank placeholder does not match. */
function editorGainedText(field: HTMLElement, text: string, before: string): boolean {
  const after = compactText(field.textContent ?? '');
  const expected = compactText(text);
  return after !== before && after.length >= expected.length && after.includes(expected);
}

/**
 * Clipboard-free paste fallback for a Lexical editor that cancels `beforeinput`
 * without taking the text. `execCommand('insertText')` fires no paste event,
 * so it cannot replace this path when the host only listens to paste.
 */
export function pasteLexicalText(field: HTMLElement, text: string): boolean {
  const view = field.ownerDocument.defaultView;
  if (!view) return false;
  try {
    const init = { bubbles: true, cancelable: true, composed: true };
    let event: Event;
    let transfer: { setData(type: string, value: string): void; getData(type: string): string };
    if (typeof view.DataTransfer === 'function') {
      transfer = new view.DataTransfer();
    } else {
      const data = new Map([['text/plain', text]]);
      transfer = {
        setData: (type, value) => data.set(type, value),
        getData: (type) => data.get(type) ?? '',
      };
    }
    transfer.setData('text/plain', text);
    event =
      typeof view.ClipboardEvent === 'function'
        ? new view.ClipboardEvent('paste', { ...init, clipboardData: transfer as DataTransfer })
        : new view.Event('paste', init);
    if ((event as ClipboardEvent).clipboardData?.getData('text/plain') !== text) {
      Object.defineProperty(event, 'clipboardData', { value: transfer });
    }
    field.dispatchEvent(event);
    return true;
  } catch {
    return false;
  }
}

/**
 * Asks Lexical to insert `text` at the field's current selection: a
 * `beforeinput` whose text rides on a `DataTransfer`, which Lexical inserts
 * itself (`insertRawText`, with its own line breaks) and cancels. Returns
 * whether the editor took it; Lexical renders the change on its next commit.
 */
export function insertLexicalText(field: HTMLElement, text: string): boolean {
  const view = field.ownerDocument.defaultView;
  if (!view || typeof view.DataTransfer !== 'function' || typeof view.InputEvent !== 'function') {
    return false;
  }
  try {
    const transfer = new view.DataTransfer();
    transfer.setData('text/plain', text);
    // The text must ride in the init dictionary: a property defined afterwards
    // lives only on the content script's isolated-world wrapper, so the page's
    // Lexical read a null dataTransfer and the quote never arrived.
    const event = new view.InputEvent('beforeinput', {
      inputType: 'insertText',
      data: null,
      dataTransfer: transfer,
      bubbles: true,
      cancelable: true,
      composed: true,
    });
    // jsdom ignores `dataTransfer` in the init dictionary.
    if (event.dataTransfer?.getData('text/plain') !== text) {
      Object.defineProperty(event, 'dataTransfer', { value: transfer });
    }
    const before = compactText(field.textContent ?? '');
    field.dispatchEvent(event);
    if (!event.defaultPrevented) return false;
    if (editorGainedText(field, text, before)) return true;
    // Lexical commits on a later microtask; re-check before treating the
    // canceled `beforeinput` as a success. Firefox Gemini leaves a blank
    // placeholder here, so a paste may be the only insertion the host takes.
    queueMicrotask(() => {
      if (field.isConnected && !editorGainedText(field, text, before)) {
        pasteLexicalText(field, text);
      }
    });
    return true;
  } catch {
    return false;
  }
}

/**
 * Asks Lexical to delete the selected text, as a native Backspace over it would.
 * Inserting an empty string leaves the selection in place. Returns whether the
 * editor took it; a bare caret is refused, since that would eat a character.
 */
export function deleteLexicalSelection(field: HTMLElement): boolean {
  const view = field.ownerDocument.defaultView;
  if (!view || field.ownerDocument.getSelection()?.isCollapsed !== false) return false;
  const event = new view.InputEvent('beforeinput', {
    inputType: 'deleteContentBackward',
    bubbles: true,
    cancelable: true,
    composed: true,
  });
  field.dispatchEvent(event);
  return event.defaultPrevented;
}

/** Asks Lexical for a line break at its selection, as a native Shift+Enter would. */
export function insertLexicalLineBreak(field: HTMLElement): void {
  const view = field.ownerDocument.defaultView;
  if (!view) return;
  field.dispatchEvent(
    new view.InputEvent('beforeinput', {
      inputType: 'insertLineBreak',
      bubbles: true,
      cancelable: true,
      composed: true,
    }),
  );
}
