import type { MathResolver } from 'pele/lazy';

const MATHML_NAMESPACE = 'http://www.w3.org/1998/Math/MathML';
/** How long a single formula may be; longer TeX stays as text. */
const MAX_TEX_LENGTH = 2_000;

type KatexModule = (typeof import('katex'))['default'];

/** Whether `code` has a `$$…$$` label, the only syntax Pele hands to its math resolver. */
export function hasMermaidMath(code: string): boolean {
  return code.includes('$$');
}

/**
 * Bare MathML for `tex`, or null when KaTeX cannot parse it. The `.katex`
 * wrapper goes, so no host KaTeX stylesheet can restyle an exported copy, and
 * the TeX annotation goes, because the sanitizer would keep its text as a
 * visible node once it drops the `<annotation>` element.
 */
function texToMathMl(katex: KatexModule, tex: string, displayMode: boolean): string | null {
  if (tex.length > MAX_TEX_LENGTH) return null;
  let markup: string;
  try {
    markup = katex.renderToString(tex, {
      output: 'mathml',
      displayMode,
      throwOnError: true,
      // Model output may not add links, classes, styles or images.
      trust: false,
      strict: 'ignore',
    });
  } catch {
    return null;
  }
  const template = document.createElement('template');
  template.innerHTML = markup;
  const math = template.content.querySelector('math');
  if (!math || math.namespaceURI !== MATHML_NAMESPACE) return null;
  math.querySelectorAll('annotation, annotation-xml').forEach((annotation) => annotation.remove());
  math
    .querySelectorAll('semantics')
    .forEach((semantics) => semantics.replaceWith(...semantics.childNodes));
  return math.outerHTML;
}

/** Lays the formula out in this document to get the box Pele reserves for it. */
function measure(markup: string, size: number, tex: string): { width: number; height: number } {
  const probe = document.createElement('div');
  probe.style.cssText = `position:absolute;left:-10000px;top:0;visibility:hidden;white-space:nowrap;line-height:normal;font-size:${size}px`;
  probe.innerHTML = markup;
  document.body.append(probe);
  const box = probe.getBoundingClientRect();
  probe.remove();
  if (box.width > 0 && box.height > 0) {
    return { width: Math.ceil(box.width), height: Math.ceil(box.height) };
  }
  // No layout (a test DOM): reserve roughly what the TeX source would take as text.
  return { width: Math.ceil(tex.length * size * 0.6), height: Math.ceil(size * 1.4) };
}

/**
 * Pele's math resolver backed by KaTeX's MathML output, which the browser
 * draws natively: no KaTeX stylesheet or font has to reach the host page.
 * Loaded only for a diagram that has `$$…$$` labels.
 */
export async function loadMermaidMath(): Promise<MathResolver> {
  const katexModule = await import('katex');
  const katex: KatexModule = katexModule.default;
  return (tex, size) => {
    const displayMode = /\\begin\{|\\\\/.test(tex);
    const markup = texToMathMl(katex, tex, displayMode);
    if (!markup) return null;
    return { html: markup, ...measure(markup, size, tex) };
  };
}
