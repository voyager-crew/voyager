import type { ILogger } from '@/core/types/common';

import type { FormulaCopyFormat } from './FormulaCopyService';

type TemmlModule = (typeof import('temml'))['default'];

let loadedTemml: TemmlModule | null = null;
let loadingTemml: Promise<TemmlModule> | null = null;

/** Start fetching the Word MathML renderer (~202 KB) only when `unicodemath` is selected. */
async function loadTemml(): Promise<TemmlModule> {
  if (loadedTemml) return loadedTemml;
  loadingTemml ??= (async () => {
    const mod = await import('temml');
    loadedTemml = mod.default;
    return loadedTemml;
  })().catch((error: unknown) => {
    loadingTemml = null;
    throw error;
  });
  return loadingTemml;
}

export function preloadTemml(): void {
  void loadTemml().catch(() => {
    /* The copy action retries and handles a failed import. */
  });
}

export type FormulaPayload = { text: string; html?: string };

export const MATHML_NS = 'http://www.w3.org/1998/Math/MathML';

function renderWordMathML(
  temml: TemmlModule,
  formula: string,
  isDisplayMode: boolean,
  logger: ILogger,
): { text: string; html?: string } {
  try {
    const strippedFormula = stripMathDelimiters(formula);
    const rawMathML = temml.renderToString(strippedFormula, {
      displayMode: isDisplayMode,
      xml: true,
      annotate: false,
      throwOnError: true,
      colorIsTextColor: true,
      trust: false,
    });
    const sanitizedMathML = stripMathMLAnnotations(rawMathML);
    const namespacedMathML = ensureMathMLNamespace(sanitizedMathML);
    const wordMathML = toWordMathML(namespacedMathML);
    const htmlWrapped = wrapMathMLForWordHtml(wordMathML);

    return { text: wordMathML, html: htmlWrapped };
  } catch (error) {
    logger.error('MathML conversion failed', { error });
    return { text: formula };
  }
}

/**
 * Wrap formula with appropriate delimiters based on format.
 * Returns synchronously for all non-MathML formats (and once Temml is warm),
 * or a Promise on the very first Word MathML copy before Temml finishes loading.
 */
export function formatFormula(
  formula: string,
  isDisplayMode: boolean,
  format: FormulaCopyFormat,
  logger: ILogger,
): { text: string; html?: string } | Promise<{ text: string; html?: string }> {
  if (format === 'unicodemath') {
    if (loadedTemml) {
      return renderWordMathML(loadedTemml, formula, isDisplayMode, logger);
    }
    return loadTemml()
      .then((temml) => renderWordMathML(temml, formula, isDisplayMode, logger))
      .catch((error) => {
        logger.error('MathML renderer failed to load', { error });
        return { text: formula };
      });
  }

  if (format === 'no-dollar') {
    return { text: formula };
  }

  if (format === 'notion') {
    // Notion format: always use $$ for both inline and display formulas
    const wrapped = `$$${formula}$$`;
    return { text: wrapped };
  }

  // Default: LaTeX format with delimiters
  const wrapped = isDisplayMode ? `$$${formula}$$` : `$${formula}$`;
  return { text: wrapped };
}

function ensureMathMLNamespace(mathML: string): string {
  if (mathML.includes('xmlns=')) {
    return mathML;
  }

  return mathML.replace('<math', `<math xmlns="${MATHML_NS}"`);
}

function toWordMathML(mathML: string): string {
  const parsed = new DOMParser().parseFromString(mathML, 'application/xml');
  if (parsed.getElementsByTagName('parsererror').length > 0) {
    return stripMathMLAnnotations(mathML);
  }

  const root = parsed.documentElement;
  if (root.localName !== 'math') {
    return stripMathMLAnnotations(mathML);
  }

  // Remove annotations (<annotation> and <annotation-xml>)
  for (const annotation of Array.from(root.getElementsByTagName('annotation'))) {
    annotation.parentNode?.removeChild(annotation);
  }
  for (const annotationXml of Array.from(root.getElementsByTagName('annotation-xml'))) {
    annotationXml.parentNode?.removeChild(annotationXml);
  }

  // Unwrap <semantics> if present at root
  const semantics = Array.from(root.getElementsByTagName('semantics')).find(
    (node) => node.parentElement === root,
  );
  if (semantics) {
    const presentation = semantics.firstElementChild;
    if (presentation) {
      while (root.firstChild) {
        root.removeChild(root.firstChild);
      }
      root.appendChild(presentation);
    }
  }

  stripPresentationAttributes(root);

  const output = document.implementation.createDocument(MATHML_NS, 'mml:math', null);
  const outputRoot = output.documentElement;

  // Copy root attributes (display, etc.), excluding namespace declarations
  for (const attr of Array.from(root.attributes)) {
    if (attr.name.startsWith('xmlns')) {
      continue;
    }
    outputRoot.setAttribute(attr.name, attr.value);
  }

  for (const child of Array.from(root.childNodes)) {
    outputRoot.appendChild(cloneNodeWithMathMLPrefix(output, child));
  }

  return new XMLSerializer().serializeToString(outputRoot);
}

function cloneNodeWithMathMLPrefix(targetDocument: Document, sourceNode: Node): Node {
  if (sourceNode.nodeType === Node.TEXT_NODE) {
    return targetDocument.createTextNode(sourceNode.nodeValue ?? '');
  }

  if (sourceNode.nodeType !== Node.ELEMENT_NODE) {
    return targetDocument.importNode(sourceNode, true);
  }

  const sourceElement = sourceNode as Element;
  const namespaceUri = sourceElement.namespaceURI;
  const localName = sourceElement.localName;

  const isMathMl = namespaceUri === MATHML_NS || namespaceUri === null;
  const qualifiedName = isMathMl ? `mml:${localName}` : sourceElement.tagName;
  const element = isMathMl
    ? targetDocument.createElementNS(MATHML_NS, qualifiedName)
    : targetDocument.createElement(qualifiedName);

  for (const attr of Array.from(sourceElement.attributes)) {
    if (attr.name.startsWith('xmlns')) {
      continue;
    }
    element.setAttribute(attr.name, attr.value);
  }

  for (const child of Array.from(sourceElement.childNodes)) {
    element.appendChild(cloneNodeWithMathMLPrefix(targetDocument, child));
  }

  return element;
}

function wrapMathMLForWordHtml(mathML: string): string {
  // Word's HTML importer is sensitive to fragments; include Start/End markers.
  return [
    `<html xmlns:mml="${MATHML_NS}">`,
    '<head><meta charset="utf-8"></head>',
    '<body><!--StartFragment-->',
    mathML,
    '<!--EndFragment--></body></html>',
  ].join('');
}

function stripMathMLAnnotations(mathML: string): string {
  return mathML
    .replace(/<annotation(?:-xml)?[\s\S]*?<\/annotation(?:-xml)?>/g, '')
    .replace(/<semantics>\s*([\s\S]*?)\s*<\/semantics>/g, '$1');
}

function stripPresentationAttributes(root: Element): void {
  if (root.hasAttribute('class')) {
    root.removeAttribute('class');
  }
  if (root.hasAttribute('style')) {
    root.removeAttribute('style');
  }

  for (const element of Array.from(root.getElementsByTagName('*'))) {
    if (element.hasAttribute('class')) {
      element.removeAttribute('class');
    }
    if (element.hasAttribute('style')) {
      element.removeAttribute('style');
    }
  }
}

function stripMathDelimiters(formula: string): string {
  const trimmed = formula.trim();

  if (trimmed.startsWith('$$') && trimmed.endsWith('$$')) {
    return trimmed.slice(2, -2);
  }

  if (trimmed.startsWith('\\[') && trimmed.endsWith('\\]')) {
    return trimmed.slice(2, -2);
  }

  if (trimmed.startsWith('\\(') && trimmed.endsWith('\\)')) {
    return trimmed.slice(2, -2);
  }

  if (trimmed.startsWith('$') && trimmed.endsWith('$')) {
    return trimmed.slice(1, -1);
  }

  return formula;
}
