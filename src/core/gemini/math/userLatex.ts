import { sameItems } from '@/core/utils/array';
import { USER_LATEX_ORIGINAL_ATTRIBUTE, hasUserLatexRendering } from '@/core/utils/userLatexSource';
import packaged from '@/features/plugins/catalog/sites/gemini/selector-data/user-latex-packaged.json';

import {
  getBundledGeminiSelectorView,
  getGeminiSelectorView,
  type GeminiSelectorOperation,
  type GeminiSelectorView,
} from '../selectors';
import { GEMINI_USER_TURN_HOSTS } from '../turnOwners';

const NON_MESSAGE_FRAMES =
  'button, textarea, input, code, pre, script, style, [contenteditable]:not([contenteditable="false"]), .cdk-visually-hidden, user-query-file-preview';
const NON_MESSAGE_CONTENT = `${NON_MESSAGE_FRAMES}, [aria-hidden="true"]`;

const SOURCE_PROTOCOL =
  'math, .katex, .katex-display, .math-inline, .math-block, .math-display, [data-math], [data-math-source], [data-user-latex-original]';

function preservesLineContent(line: HTMLElement): boolean {
  // Earlier lines in this same pass already contain our output when a later KaTeX await resolves.
  if (line.hasAttribute(USER_LATEX_ORIGINAL_ATTRIBUTE) && hasUserLatexRendering(line)) return true;
  if (line.matches(SOURCE_PROTOCOL) || line.hasAttribute('role')) return false;
  return Array.from(line.querySelectorAll('*')).every((child) => {
    // Quote styling owns this decoration; the renderer saves and restores its original node.
    if (child.matches('span.gv-rendered-quote-marker')) return true;
    return (
      child.tagName === 'SPAN' &&
      !child.matches(`${SOURCE_PROTOCOL}, ${NON_MESSAGE_CONTENT}`) &&
      !child.hasAttribute('role') &&
      !Array.from(child.classList).some((name) => name.startsWith('gv-'))
    );
  });
}

/**
 * Gemini marks each sent line aria-hidden and reads a visually hidden copy instead (#1130), so
 * aria-hidden excludes content only around or inside a line, never on the line itself.
 */
function outsideMessage(element: Element, line: Element | null): boolean {
  for (let node: Element | null = element; node; node = node.parentElement) {
    if (node.matches(node === line ? NON_MESSAGE_FRAMES : NON_MESSAGE_CONTENT)) return true;
  }
  return false;
}

/** Native paragraphs prove line boundaries independently of the online class name. */
function nativeLines(doc: Document): HTMLElement[] | null {
  const lines: HTMLElement[] = [];
  for (const host of doc.querySelectorAll(GEMINI_USER_TURN_HOSTS)) {
    const paragraphs = Array.from(host.querySelectorAll<HTMLElement>('p')).filter(
      (line) => !outsideMessage(line, line),
    );
    // A repaired whole-line renderer must not flatten a code/link/math frame into plain text.
    if (!paragraphs.every(preservesLineContent)) return null;
    const paragraphSet = new Set(paragraphs);
    const walker = doc.createTreeWalker(host, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const parent = node.parentElement;
      if (!parent || !node.textContent?.trim()) continue;
      const paragraph = parent.closest('p');
      if (outsideMessage(parent, paragraph)) continue;
      // A fragment that omits a line or bare text must never become a complete message read.
      if (!paragraph || !paragraphSet.has(paragraph)) return null;
    }
    lines.push(...paragraphs);
  }
  return lines;
}

/** One full scan, also reused by quote styling and the post-KaTeX identity check. */
export function resolveGeminiUserLatexLines(
  doc: Document,
  view: GeminiSelectorView = getGeminiSelectorView(),
): GeminiSelectorOperation<HTMLElement[]> {
  const bundle = getBundledGeminiSelectorView();
  const read = (selected: GeminiSelectorView) =>
    Array.from(doc.querySelectorAll<HTMLElement>(selected.profiles['userLatex.lines'].join(',')));
  const bundled = read(bundle);
  if (!view.remoteKeys.has('userLatex.lines')) return { value: bundled, view: bundle };
  try {
    const candidates = read(view);
    const expected = bundled.length > 0 ? bundled : nativeLines(doc);
    if (expected && expected.length > 0 && sameItems(candidates, expected)) {
      return { value: candidates, view };
    }
  } catch {
    // Invalid or incomplete online reads never alter the bundled scan.
  }
  return { value: bundled, view: bundle };
}

/**
 * On a Gemini message whose own text fits Gemini's collapse threshold, its value the token of
 * the renderer that read it. Rendered math can make such a message taller, and Gemini then
 * collapses it: Expand rebuilds the message from its raw text, finds it fits and forgets the
 * expansion, and the math collapses it again (#1195). Content styles keep such a message
 * unclamped, as Gemini shows it without the math.
 *
 * The reading is taken only from raw text, so it is not redone when the window narrows or the
 * font grows afterwards: a marked message stays whole even if its raw text would now be
 * collapsed, until Gemini rebuilds it (an edit, Expand, or a click on the bubble, which still
 * shows its raw text until the next render pass).
 */
export const GEMINI_USER_LATEX_FITS_ATTRIBUTE = 'data-gv-user-latex-fits';

/** Gemini's luminous bubble collapses a message taller than five rows. */
const MAX_FIT_ROWS = 5;
const FIT = packaged as Record<
  'userLatex.fitHost' | 'userLatex.fitBubble' | 'userLatex.fitText' | 'userLatex.fitCollapsed',
  string
>;
const RENDERED_MATH = '[class^="gv-user-latex-"], [class*=" gv-user-latex-"]';

/**
 * Whether Gemini keeps the raw text of `host` whole, by its own rule; null while it cannot be
 * measured (hidden or not laid out). Anything unrecognised reads as not fitting. Reads layout.
 */
function rawTextFits(host: Element): boolean | null {
  const text = host.querySelector<HTMLElement>(FIT['userLatex.fitText']);
  if (!text || !host.querySelector(FIT['userLatex.fitBubble'])) return false;
  if (host.querySelector(FIT['userLatex.fitCollapsed'])) return false;
  const row = Number.parseFloat(getComputedStyle(text).lineHeight);
  if (!(row > 0) || text.clientHeight === 0) return null;
  // Gemini's own measure, so a message it has not measured yet reads the same.
  return text.scrollHeight <= MAX_FIT_ROWS * row + 1;
}

/**
 * Re-reads, for `owner`, every message holding one of `lines` while it shows raw text; once
 * rendered, its last raw reading stands. Only a message with math (`hasMath` on a line) is
 * marked, and a mark another renderer holds is left alone. All layout is read before any mark
 * changes, and only messages with unrendered math are measured. Returns the messages `owner`
 * now marks.
 */
export function updateGeminiUserLatexFits(
  lines: readonly Element[],
  owner: string,
  hasMath: (line: Element) => boolean,
): Element[] {
  const math = new Map<Element, boolean>();
  for (const line of lines) {
    const host = line.closest(FIT['userLatex.fitHost']);
    if (!host || math.get(host)) continue;
    math.set(host, hasMath(line));
  }
  const readings: Array<[Element, boolean | null]> = [];
  for (const [host, withMath] of math) {
    const holder = host.getAttribute(GEMINI_USER_LATEX_FITS_ATTRIBUTE);
    if ((holder !== null && holder !== owner) || host.querySelector(RENDERED_MATH)) continue;
    if (withMath) readings.push([host, rawTextFits(host)]);
    else if (holder !== null) readings.push([host, false]);
  }
  for (const [host, fits] of readings) {
    if (fits === true) host.setAttribute(GEMINI_USER_LATEX_FITS_ATTRIBUTE, owner);
    else if (fits === false) host.removeAttribute(GEMINI_USER_LATEX_FITS_ATTRIBUTE);
  }
  return readings.filter(([, fits]) => fits === true).map(([host]) => host);
}

/** Removes `owner`'s mark from `host`, attached or not. */
export function clearGeminiUserLatexFit(host: Element, owner: string): void {
  if (host.getAttribute(GEMINI_USER_LATEX_FITS_ATTRIBUTE) === owner) {
    host.removeAttribute(GEMINI_USER_LATEX_FITS_ATTRIBUTE);
  }
}
