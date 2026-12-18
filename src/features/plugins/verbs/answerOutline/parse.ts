// TeX kept from inline formulas, made readable for a one-line entry.
const TEX_SYMBOLS: Readonly<Record<string, string>> = {
  times: '×',
  cdot: '·',
  div: '÷',
  pm: '±',
  le: '≤',
  leq: '≤',
  ge: '≥',
  geq: '≥',
  neq: '≠',
  approx: '≈',
  infty: '∞',
  to: '→',
  rightarrow: '→',
};

/** An entry title as shown: no trailing colon, common TeX escapes and symbols resolved. */
export function displayTitle(title: string): string {
  const text = title
    .replace(/\\([%$&#_{}])/g, '$1')
    .replace(/\\([a-z]+)(?![a-z])/gi, (match, name: string) => TEX_SYMBOLS[name] ?? match)
    .replace(/\s*[:：]\s*$/u, '')
    .trim();
  return text || title;
}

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

const CN_DIGITS = '零一二三四五六七八九';

// The number of a "1." / "第一题" / "Q2" label, or null.
function labelNumber(text: string): number | null {
  const plain = /^(\d{1,3})\s*[.、)）]/u.exec(text);
  if (plain) return Number(plain[1]);
  const question = QUESTION.exec(text);
  if (!question) return null;
  const digits = /\d+/.exec(question[0]);
  if (digits) return Number(digits[0]);
  const cn = /[一二三四五六七八九十零〇]+/u.exec(question[0])?.[0].replace('〇', '零') ?? '';
  const [tens, ones] = cn.includes('十') ? cn.split('十') : ['', cn];
  const value =
    (cn.includes('十') ? Math.max(CN_DIGITS.indexOf(tens), 1) * 10 : 0) +
    Math.max(CN_DIGITS.indexOf(ones), 0);
  return value || null;
}

function firstSentence(text: string, max = 40): string {
  const sentence = /^.*?(?:[。！？]|[!?.:：](?=\s|$))/u.exec(text)?.[0] ?? text;
  if (sentence.length <= max) return sentence;
  const cut = sentence.slice(0, max);
  const space = cut.lastIndexOf(' ');
  return (space > max / 2 ? cut.slice(0, space) : cut).trimEnd() + '…';
}

// The leading bold text of a paragraph or list item, when nothing precedes it.
function boldLead(element: Element): Element | null {
  const lead = element.firstElementChild;
  if (!lead?.matches('strong,b')) return null;
  for (let node = element.firstChild; node && node !== lead; node = node.nextSibling)
    if (node.textContent?.trim()) return null;
  return lead;
}

// A part that opens with a short bold label and goes on in the same
// paragraph ("**1. Linear equation:** Solve…", "**第 1 题：**解…"). A bare
// label ("**1.**") borrows the body's first sentence for its title. Leads
// that start a sentence ("**1. First,**") are prose.
function leadPart(element: Element): { title: string; number: number } | null {
  const lead = boldLead(element);
  if (!lead) return null;
  const title = label(lead);
  const text = title.normalize('NFKC');
  const full = label(element);
  const number = labelNumber(text);
  if (number === null || full.length <= title.length || !short(text) || /[,，;；、]$/u.test(text))
    return null;
  const labelled = QUESTION.exec(text)?.[0] ?? /^\d{1,3}\s*[.、)）]/u.exec(text)?.[0] ?? '';
  const named = /\p{L}/u.test(text.slice(labelled.length));
  const rest = full.slice(full.indexOf(title) + title.length).trim();
  const gap = /[：、）]$/u.test(title) ? '' : ' ';
  return { title: named ? title : title + gap + firstSentence(rest), number };
}

// An ordered list that carries the answer: three or more top-level items,
// each with real content, not a short bullet list inside prose.
const MAIN_LIST_ITEMS = 3;
const MAIN_LIST_ITEM_CHARS = 30;
let passLists: Map<Element, boolean> | undefined;

function mainList(list: Element): boolean {
  const known = passLists?.get(list);
  if (known !== undefined) return known;
  const items = [...list.children].filter((item) => item.matches('li'));
  const result =
    list.matches('ol') &&
    items.length >= MAIN_LIST_ITEMS &&
    items.every((item) => label(item).length >= MAIN_LIST_ITEM_CHARS);
  passLists?.set(list, result);
  return result;
}

function listItemTitle(item: Element, list: HTMLOListElement): string {
  const index = [...list.children].filter((child) => child.matches('li')).indexOf(item);
  const content = item.firstElementChild?.matches('p') ? item.firstElementChild : item;
  const lead = boldLead(content);
  const leadText = lead ? label(lead) : '';
  const title =
    leadText && short(leadText.normalize('NFKC')) && !/[,，;；、]$/u.test(leadText)
      ? leadText
      : firstSentence(label(content));
  return `${(list.start || 1) + index}. ${title}`;
}

// A paragraph's title when the whole line is short.
function headline(element: Element): string | null {
  const full = label(element);
  return short(full.normalize('NFKC')) ? full : null;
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
  passLists = new Map();
  try {
    return parse(body, excluded, seen).map((entry) => ({
      ...entry,
      title: displayTitle(entry.title),
    }));
  } finally {
    passLabels = undefined;
    passLists = undefined;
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
      const structured =
        structuredListItem(target, seen) &&
        (structuredListItem(target.previousElementSibling, seen) ||
          structuredListItem(target.nextElementSibling, seen));
      if (structured || mainList(list)) {
        const entry = {
          target,
          title: structured ? title : listItemTitle(target, list as HTMLOListElement),
          level,
        };
        const run = numbered.at(-1);
        if (run && list.parentElement === run.entry.target.parentElement) nested.push(entry);
        else {
          flushNumbers();
          entries.push(entry);
        }
      }
      continue;
    }
    const section = numberedSection(target, head, seen);
    const part = section === null && target.matches('p') ? leadPart(target) : null;
    const number = section ?? part?.number ?? null;
    const partTitle = section !== null ? head : part?.title;
    if (number === null || !partTitle) continue;
    const previous = numbered.at(-1);
    if (
      previous &&
      (previous.number + 1 !== number ||
        previous.entry.target.parentElement !== target.parentElement)
    )
      flushNumbers();
    numbered.push({ entry: { target, title: partTitle, level }, number });
  }
  flushNumbers();
  return entries;
}
