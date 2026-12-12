/** A repaired root cannot cut away a heading, code block, link, math or image protocol frame. */
export function preservesGeminiContentFrames(candidate: Element, host: Element): boolean {
  let current: Element | null = candidate;
  while (current && current !== host) {
    // Angular's custom elements and presentation attributes wrap real answers; only
    // content protocol frames are unsafe to skip when extraction starts at the repair.
    if (
      current.matches(
        'h1, h2, h3, h4, h5, h6, p, pre, code, a, ul, ol, li, dl, dt, dd, table, thead, tbody, tfoot, tr, th, td, blockquote, b, strong, em, i, u, s, sub, sup, figure, figcaption, math, img, svg, canvas, code-block, table-block, single-image, generated-image, .code-block, .math-block, .math-inline, .katex, .katex-display, .image-container, .attachment-container, .generated-images, [data-math], [data-full-size-image-uri], [role="heading"], [role="link"], [role="listitem"], [role="table"], [role="math"]',
      ) ||
      Array.from(current.classList).some((name) => name.startsWith('gv-'))
    )
      return false;
    current = current.parentElement;
  }
  return current === host;
}
