/** Compare text the way an editor and thread render it (NFC, whitespace collapsed). */
export function normalizeForCompare(text: string): string {
  return text
    .normalize('NFC')
    .replace(/[\u200b\ufeff]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Extract visible text skipping Material/Gem icons, SVGs, and `aria-hidden="true"` nodes. */
export function cleanTextWithoutIcons(el: Element): string {
  const walk = (node: Node): string => {
    if (node.nodeType === Node.TEXT_NODE) return node.nodeValue ?? '';
    if (!(node instanceof Element)) return '';
    const tag = node.tagName.toLowerCase();
    if (
      tag === 'mat-icon' ||
      tag === 'gem-icon' ||
      tag === 'svg' ||
      node.getAttribute('aria-hidden') === 'true'
    ) {
      return '';
    }
    const inner = Array.from(node.childNodes).map(walk).join('');
    return tag === 'br' ? ' ' : inner;
  };
  return normalizeForCompare(walk(el));
}
