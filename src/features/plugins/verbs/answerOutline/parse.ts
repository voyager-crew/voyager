export interface OutlineEntry {
  readonly target: HTMLElement;
  readonly title: string;
  readonly level: number;
}

const HEADING = 'h1,h2,h3,h4,h5,h6';
const EXCLUDED =
  'pre, blockquote, math, .katex-display, mjx-container[display="true"], [role="math"], ' +
  'model-thoughts, .thoughts-container, .thoughts-content, [hidden], [inert], [aria-hidden="true"], ' +
  '[role="toolbar"], .gv-answer-outline';
// Latin labels need a separator so prose ("Q3 revenue grew", "Problem 2 is")
// and table values ("Q1 2026") are not read as question titles.
// Simplified and Traditional Chinese and Japanese labels: 第1题, 第1題, 第1問, 问题1, 問題1, 題目1, 問1.
const QUESTION =
  /^(?:(?:第\s*[\d一二三四五六七八九十百零〇]+\s*[题題問]|(?:题目|題目|问题|問題|問)\s*\d+)(?=$|[\s:：.、)）—-])|(?:question|problem|q)\s*\d+(?=$|\s*[.:：)）]))/iu;
// A title ends without sentence punctuation; only a bare label ("Q1.") may end in a period.
const SENTENCE_END = /[。.!?！？]$/u;
const BARE_LABEL = /^(?:(?:question|problem|q)\s*\d+|\d{1,3})\s*\.$/iu;
const STEP =
  /^(?:第\s*[\d一二三四五六七八九十]+\s*步|(?:步骤|步驟)\s*\d+|step\s*\d+)(?=$|[\s:：.、)）—-])/iu;
const STEP_GROUP = /^(?:解题步骤|解题过程|解答步骤|solution steps|steps)\s*[:：]?$/iu;
const NUMBER = /^(\d{1,3})\s*[.、)）]\s*([^\d\s].*)$/u;

/** Display state per element for one pass, so ancestors are styled once. */
export type VisibilityCache = Map<Element, boolean>;

export function displayed(element: Element, cache?: VisibilityCache): boolean {
  const known = cache?.get(element);
  if (known !== undefined) return known;
  const style = element.ownerDocument.defaultView?.getComputedStyle(element);
  const shown =
    style?.display !== 'none' &&
    style?.visibility !== 'hidden' &&
    style?.visibility !== 'collapse' &&
    (!element.parentElement || displayed(element.parentElement, cache));
  cache?.set(element, shown);
  return shown;
}

export function visible(element: Element, cache?: VisibilityCache): boolean {
  if (!element.isConnected || element.closest(EXCLUDED)) return false;
  return displayed(element, cache);
}

const LABEL_DROP = EXCLUDED + ', ol, ul, button';
// Inline formulas keep their TeX source: Gemini's `data-math`, else KaTeX's annotation.
const INLINE_MATH = '[data-math], .katex';
const DISPLAY_MATH = '.katex-display, .math-block, mjx-container[display="true"]';

// Labels read in the current parse pass; a paragraph is read up to three times.
let passLabels: Map<Element, string> | undefined;

function label(element: Element): string {
  const known = passLabels?.get(element);
  if (known !== undefined) return known;
  const text = element.querySelector(INLINE_MATH + ', ' + LABEL_DROP)
    ? stripped(element)
    : (element.textContent ?? '');
  const result = text.replace(/\s+/g, ' ').trim();
  passLabels?.set(element, result);
  return result;
}

function stripped(element: Element): string {
  const copy = element.cloneNode(true) as Element;
  copy.querySelectorAll(INLINE_MATH).forEach((formula) => {
    if (!copy.contains(formula) || formula.closest(DISPLAY_MATH)) return;
    const tex =
      formula.getAttribute('data-math') ??
      formula.querySelector('annotation[encoding="application/x-tex"]')?.textContent;
    if (tex?.trim()) formula.replaceWith(tex.trim());
  });
  copy.querySelectorAll(LABEL_DROP).forEach((item) => item.remove());
  return copy.textContent ?? '';
}

function short(title: string): boolean {
  return title.length <= 80 && (!SENTENCE_END.test(title) || BARE_LABEL.test(title));
}

// A bold lead titles a long paragraph only when it names the section: a
// number or question label followed by words, not a bare "Q1:" or "1. First,".
function namesSection(lead: string): boolean {
  const text = lead.normalize('NFKC');
  if (!short(text) || /[,，;；、]$/u.test(text)) return false;
  if (NUMBER.test(text)) return true;
  const question = QUESTION.exec(text);
  return !!question && /\p{L}/u.test(text.slice(question[0].length));
}

// A paragraph's title: the whole line when short, else a short bold lead
// ("**1. Inputs:** long explanation…").
function headline(element: Element): string | null {
  const full = label(element);
  if (short(full.normalize('NFKC'))) return full;
  const lead = element.firstElementChild;
  if (!lead?.matches('strong,b')) return null;
  for (let node = element.firstChild; node && node !== lead; node = node.nextSibling)
    if (node.textContent?.trim()) return null;
  const title = label(lead);
  return title && namesSection(title) ? title : null;
}

// A numbered paragraph that opens a section: its content follows as siblings
// (paragraphs, code, lists) up to the next numbered paragraph.
function numberedSection(
  element: HTMLElement,
  title: string | null,
  seen: VisibilityCache,
): number | null {
  const match = title && NUMBER.exec(title.normalize('NFKC'));
  const next = element.nextElementSibling;
  if (!match || !next || next.matches(HEADING) || !visible(next, seen)) return null;
  if (next.matches('p')) {
    const nextText = label(next).normalize('NFKC');
    if (!nextText || NUMBER.test(nextText) || QUESTION.test(nextText)) return null;
  }
  return Number(match[1]);
}

function structuredListItem(item: Element | null, seen: VisibilityCache): boolean {
  if (!item?.matches('ol > li') || !visible(item, seen)) return false;
  const title = item.firstElementChild;
  if (!title) return false;
  return (
    (title.matches(HEADING) ||
      (title.matches('p') && !!title.firstElementChild?.matches('b,strong'))) &&
    !!title.nextElementSibling?.matches('p') &&
    !!label(title.nextElementSibling)
  );
}

export function parseAnswerOutline(
  body: HTMLElement,
  excluded = '',
  seen: VisibilityCache = new Map(),
): OutlineEntry[] {
  passLabels = new Map();
  try {
    return parse(body, excluded, seen);
  } finally {
    passLabels = undefined;
  }
}

function parse(body: HTMLElement, excluded: string, seen: VisibilityCache): OutlineEntry[] {
  const candidates = [...body.querySelectorAll<HTMLElement>(HEADING + ',p,ol > li')];
  const entries: OutlineEntry[] = [];
  const numbered: { entry: OutlineEntry; number: number }[] = [];
  // Structured list items inside a numbered run belong to its sections; they
  // are listed only if the run turns out not to be one.
  const nested: OutlineEntry[] = [];
  const flushNumbers = () => {
    if (numbered.length > 1) entries.push(...numbered.map(({ entry }) => entry));
    else entries.push(...nested);
    numbered.length = 0;
    nested.length = 0;
  };
  let level = 1;
  let questionLevel: number | undefined;
  for (const target of candidates) {
    if (target.closest('td,th') || !visible(target, seen) || (excluded && target.closest(excluded)))
      continue;
    const heading = target.matches(HEADING);
    const list = target.closest('ol,ul');
    if (list && (!target.matches('ol > li') || list.parentElement?.closest('li'))) continue;
    const title = label(target.matches('li') ? (target.firstElementChild ?? target) : target);
    const normalized = title.normalize('NFKC');
    if (!title || STEP.test(normalized) || STEP_GROUP.test(normalized)) continue;
    const head = heading ? title : target.matches('p') ? headline(target) : null;
    const question = !!head && QUESTION.test(head.normalize('NFKC'));
    if (heading || question) {
      flushNumbers();
      if (heading) level = Number(target.tagName[1]);
      if (question) questionLevel = heading ? level : (questionLevel ?? level);
      else if (questionLevel !== undefined && level <= questionLevel) questionLevel = undefined;
      entries.push({
        target,
        title: head ?? title,
        level: question ? (questionLevel ?? level) : level,
      });
      continue;
    }
    if (questionLevel !== undefined) continue;
    if (list) {
      if (
        structuredListItem(target, seen) &&
        (structuredListItem(target.previousElementSibling, seen) ||
          structuredListItem(target.nextElementSibling, seen))
      ) {
        const run = numbered.at(-1);
        if (run && list.parentElement === run.entry.target.parentElement)
          nested.push({ target, title, level });
        else {
          flushNumbers();
          entries.push({ target, title, level });
        }
      }
      continue;
    }
    const number = numberedSection(target, head, seen);
    if (number === null || !head) continue;
    const previous = numbered.at(-1);
    if (
      previous &&
      (previous.number + 1 !== number ||
        previous.entry.target.parentElement !== target.parentElement)
    )
      flushNumbers();
    numbered.push({ entry: { target, title: head, level }, number });
  }
  flushNumbers();
  return entries;
}
