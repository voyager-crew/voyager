/**
 * A Lexical-shaped composer for jsdom, as Kimi renders its composer (measured
 * live 2026-10-24): `<p dir="ltr"><span data-lexical-text="true">…</span></p>`,
 * an empty `<p><br></p>`, line breaks as `<br>`. Like Lexical it keeps its own
 * text: it applies only the `beforeinput` edits it handles itself (text on a
 * `DataTransfer`, as Lexical's `insertRawText` path, and `insertLineBreak`),
 * rendering on the next microtask as Lexical commits, and reverts any native
 * DOM edit on `input`.
 */

/** jsdom has no `DataTransfer`; the subset `beforeinput` needs. */
class TextTransfer {
  private readonly data = new Map<string, string>();
  setData(type: string, value: string): void {
    this.data.set(type, value);
  }
  getData(type: string): string {
    return this.data.get(type) ?? '';
  }
  get types(): string[] {
    return [...this.data.keys()];
  }
}

export interface FakeLexical {
  /** The editor's own text, with `\n` for each line break. */
  text(): string;
  /** Removes the `DataTransfer` stand-in. */
  restore(): void;
}

export function mountFakeLexical(root: HTMLElement, initial = ''): FakeLexical {
  const view = root.ownerDocument.defaultView!;
  const hadTransfer = 'DataTransfer' in view;
  if (!hadTransfer) Object.assign(view, { DataTransfer: TextTransfer });
  let text = initial;
  let rendered = '';
  root.setAttribute('data-lexical-editor', 'true');

  const render = (): void => {
    const paragraph = root.ownerDocument.createElement('p');
    if (text === '') paragraph.append(root.ownerDocument.createElement('br'));
    else {
      paragraph.dir = 'ltr';
      text.split('\n').forEach((line, index) => {
        if (index > 0) paragraph.append(root.ownerDocument.createElement('br'));
        if (!line) return;
        const span = root.ownerDocument.createElement('span');
        span.setAttribute('data-lexical-text', 'true');
        span.textContent = line;
        paragraph.append(span);
      });
    }
    root.replaceChildren(paragraph);
    rendered = root.innerHTML;
  };

  /** The text offset of a DOM point inside the editor. */
  const offsetOf = (node: Node, offset: number): number => {
    const range = root.ownerDocument.createRange();
    range.selectNodeContents(root);
    range.setEnd(node, offset);
    const before = range.cloneContents();
    return (before.textContent ?? '').length + before.querySelectorAll('br').length;
  };

  /** Lexical puts the caret after its edit when it commits. */
  const placeCaret = (offset: number): void => {
    let left = offset;
    for (const node of root.querySelectorAll('span, br')) {
      if (node.localName === 'br' && left === 0) {
        root.ownerDocument
          .getSelection()
          ?.collapse(node.parentNode, [...node.parentNode!.childNodes].indexOf(node));
        return;
      }
      const length = node.localName === 'br' ? 1 : (node.textContent ?? '').length;
      if (node.localName === 'span' && left <= length) {
        root.ownerDocument.getSelection()?.collapse(node.firstChild, left);
        return;
      }
      left -= length;
    }
    root.ownerDocument.getSelection()?.selectAllChildren(root);
    root.ownerDocument.getSelection()?.collapseToEnd();
  };

  root.addEventListener('beforeinput', (event) => {
    const input = event as InputEvent;
    const inserted =
      input.inputType === 'insertLineBreak'
        ? '\n'
        : input.inputType === 'deleteContentBackward'
          ? ''
          : input.inputType === 'insertText' && input.data === null
            ? input.dataTransfer?.getData('text/plain')
            : undefined;
    const selection = root.ownerDocument.getSelection();
    if (inserted === undefined) return;
    if (!selection?.rangeCount || !root.contains(selection.getRangeAt(0).commonAncestorContainer))
      return;
    event.preventDefault();
    const range = selection.getRangeAt(0);
    const start = text === '' ? 0 : offsetOf(range.startContainer, range.startOffset);
    const end = text === '' ? 0 : offsetOf(range.endContainer, range.endOffset);
    text = text.slice(0, start) + inserted + text.slice(end);
    const caret = start + inserted.length;
    queueMicrotask(() => {
      render();
      placeCaret(caret);
    });
  });
  // A native edit never reaches Lexical's state: the next reconcile puts the DOM back.
  root.addEventListener('input', () => {
    if (root.innerHTML !== rendered) render();
  });
  render();

  return {
    text: () => text,
    restore: () => {
      if (!hadTransfer) Reflect.deleteProperty(view, 'DataTransfer');
    },
  };
}
