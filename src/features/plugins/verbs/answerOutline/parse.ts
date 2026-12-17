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
const QUESTION =
  /^(?:(?:第\s*[\d一二三四五六七八九十百零〇]+\s*题|(?:题目|问题)\s*\d+)(?=$|[\s:：.、)）—-])|(?:question|problem|q)\s*\d+(?=$|\s*[.:：)）]))/iu;
const SENTENCE_END = /[。!?！？]$/u;
const STEP =
  /^(?:第\s*[\d一二三四五六七八九十]+\s*步|步骤\s*\d+|step\s*\d+)(?=$|[\s:：.、)）—-])/iu;
const STEP_GROUP = /^(?:解题步骤|解题过程|解答步骤|solution steps|steps)\s*[:：]?$/iu;
const NUMBER = /^(\d{1,3})\s*[.、)）]\s*([^\d\s].*)$/u;

/** Display state per element for one pass, so ancestors are styled once. */
export type VisibilityCache = Map<Element, boolean>;

function displayed(element: Element, cache?: VisibilityCache): boolean {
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

function label(element: Element): string {
  const copy = element.cloneNode(true) as Element;
  copy.querySelectorAll(EXCLUDED + ', ol, ul, button').forEach((item) => item.remove());
  return (copy.textContent ?? '').replace(/\s+/g, ' ').trim();
}

function short(title: string): boolean {
  return title.length <= 80 && !SENTENCE_END.test(title);
}

function numberedParagraph(element: HTMLElement, seen: VisibilityCache): number | null {
  const lead = element.firstElementChild;
  const next = element.nextElementSibling;
  if (!next?.matches('p') || !visible(next, seen)) return null;
  const title = label(element).normalize('NFKC');
  if (!lead?.matches('strong,b') && !short(title)) return null;
  const match = NUMBER.exec(title);
  const nextText = label(next).normalize('NFKC');
  return match && nextText && !NUMBER.test(nextText) && !QUESTION.test(nextText)
    ? Number(match[1])
    : null;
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
  const candidates = [...body.querySelectorAll<HTMLElement>(HEADING + ',p,ol > li')];
  const entries: OutlineEntry[] = [];
  const numbered: { entry: OutlineEntry; number: number }[] = [];
  const flushNumbers = () => {
    if (numbered.length > 1) entries.push(...numbered.map(({ entry }) => entry));
    numbered.length = 0;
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
    const question = QUESTION.test(normalized) && (heading || short(normalized));
    if (heading || question) {
      flushNumbers();
      if (heading) level = Number(target.tagName[1]);
      if (question) questionLevel = heading ? level : (questionLevel ?? level);
      else if (questionLevel !== undefined && level <= questionLevel) questionLevel = undefined;
      entries.push({
        target,
        title,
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
        flushNumbers();
        entries.push({ target, title, level });
      }
      continue;
    }
    const number = numberedParagraph(target, seen);
    if (number === null) continue;
    const previous = numbered.at(-1);
    if (
      previous &&
      (previous.number + 1 !== number ||
        previous.entry.target.nextElementSibling?.nextElementSibling !== target)
    )
      flushNumbers();
    numbered.push({ entry: { target, title, level }, number });
  }
  flushNumbers();
  return entries;
}
