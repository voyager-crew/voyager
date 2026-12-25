/**
 * Even out title lines and avoid a stray last word in body text.
 *
 * Uses `text-wrap-style` rather than the `text-wrap` shorthand, which would also
 * reset an inherited `nowrap`. Browsers without it keep their normal wrapping.
 *
 * Balancing alone splits Chinese and Korean titles mid-word. `keep-all` moves the
 * break to punctuation or a space; `anywhere` still breaks a run wider than the line.
 */
export function buildTextWrapExportStyles(titleSelector: string, contentScope: string): string {
  return `
      ${titleSelector},
      ${contentScope} :is(h1, h2, h3, h4, h5, h6) {
        text-wrap-style: balance;
        word-break: keep-all;
        overflow-wrap: anywhere;
      }

      ${contentScope} :is(p, li, blockquote, figcaption) {
        text-wrap-style: pretty;
      }

      /* Code inside a list item or quote would otherwise inherit it. */
      ${contentScope} pre {
        text-wrap-style: auto;
      }
  `;
}
