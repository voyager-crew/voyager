import { afterEach, expect, it, vi } from 'vitest';

import { insertLexicalText } from './lexical';

class Transfer {
  private text = '';
  setData(_type: string, value: string): void {
    this.text = value;
  }
  getData(): string {
    return this.text;
  }
}
class PageTransfer extends Transfer {}

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

/** The transfer the page's editor is handed. */
function insertedWith(): unknown {
  const field = document.createElement('div');
  document.body.append(field);
  let transfer: unknown;
  field.addEventListener('beforeinput', (event) => {
    transfer = event.dataTransfer;
    event.preventDefault();
  });
  expect(insertLexicalText(field, 'Saved prompt')).toBe(true);
  return transfer;
}

it("carries the text in the page's own DataTransfer on Firefox, which blanks any other", () => {
  vi.stubGlobal('DataTransfer', Transfer);
  vi.stubGlobal('wrappedJSObject', { DataTransfer: PageTransfer });
  const transfer = insertedWith();
  expect(transfer).toBeInstanceOf(PageTransfer);
  expect((transfer as Transfer).getData()).toBe('Saved prompt');
});

it('uses the only DataTransfer there is elsewhere', () => {
  vi.stubGlobal('DataTransfer', Transfer);
  expect(insertedWith()).toBeInstanceOf(Transfer);
});
