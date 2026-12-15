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
const QUESTION =
  /^(?:第\s*[\d一二三四五六七八九十百零〇]+\s*题|(?:题目|问题)\s*\d+|(?:question|problem|q)\s*\d+)(?=$|[\s:：.、)）—-])/iu;
const STEP =
  /^(?:第\s*[\d一二三四五六七八九十]+\s*步|步骤\s*\d+|step\s*\d+)(?=$|[\s:：.、)）—-])/iu;
const STEP_GROUP = /^(?:解题步骤|解题过程|解答步骤|solution steps|steps)\s*[:：]?$/iu;
const NUMBER = /^(\d+)\s*[.、)）]\s*([^\d\s].*)$/u;

export function visible(element: Element): boolean {
  if (!element.isConnected || element.closest(EXCLUDED)) return false;
  for (let current: Element | null = element; current; current = current.parentElement) {
    const style = current.ownerDocument.defaultView?.getComputedStyle(current);
    if (
      style?.display === 'none' ||
      style?.visibility === 'hidden' ||
      style?.visibility === 'collapse'
    )
      return false;
  }
  return true;
}

function label(element: Element): string {
  const copy = element.cloneNode(true) as Element;
  copy.querySelectorAll(EXCLUDED + ', ol, ul, button').forEach((item) => item.remove());
  return (copy.textContent ?? '').replace(/\s+/g, ' ').trim();
}

function numberedParagraph(element: HTMLElement): number | null {
  const lead = element.firstElementChild;
  const next = element.nextElementSibling;
  if (!next?.matches('p') || !visible(next)) return null;
  const title = label(element).normalize('NFKC');
  if (!lead?.matches('strong,b') && (title.length > 80 || /[。!?！？]$/u.test(title))) return null;
  const match = NUMBER.exec(title);
  const nextText = label(next).normalize('NFKC');
  return match && nextText && !NUMBER.test(nextText) && !QUESTION.test(nextText)
    ? Number(match[1])
    : null;
}

function structuredListItem(item: Element | null): boolean {
  if (!item?.matches('ol > li') || !visible(item)) return false;
  const title = item.firstElementChild;
  if (!title) return false;
  return (
    (title.matches(HEADING) ||
      (title.matches('p') && !!title.firstElementChild?.matches('b,strong'))) &&
    !!title.nextElementSibling?.matches('p') &&
    !!label(title.nextElementSibling)
  );
}

export function parseAnswerOutline(body: HTMLElement, excluded = ''): OutlineEntry[] {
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
    if (!visible(target) || (excluded && target.closest(excluded))) continue;
    const heading = target.matches(HEADING);
    const list = target.closest('ol,ul');
    if (list && (!target.matches('ol > li') || list.parentElement?.closest('li'))) continue;
    const title = label(target.matches('li') ? (target.firstElementChild ?? target) : target);
    const normalized = title.normalize('NFKC');
    if (!title || STEP.test(normalized) || STEP_GROUP.test(normalized)) continue;
    const question = QUESTION.test(normalized);
    if (heading || question) {
      flushNumbers();
      if (heading) level = Number(target.tagName[1]);
      if (question) questionLevel = heading ? level : (questionLevel ?? level);
      else if (questionLevel !== undefined && level <= questionLevel) questionLevel = undefined;
      entries.push({ target, title, level: question ? (questionLevel ?? level) : level });
      continue;
    }
    if (questionLevel !== undefined) continue;
    if (list) {
      if (
        structuredListItem(target) &&
        (structuredListItem(target.previousElementSibling) ||
          structuredListItem(target.nextElementSibling))
      ) {
        flushNumbers();
        entries.push({ target, title, level });
      }
      continue;
    }
    const number = numberedParagraph(target);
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
