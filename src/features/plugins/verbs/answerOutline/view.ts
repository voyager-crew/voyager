import { createChevronRightIcon } from '@/core/icons/folderIcons';
import { createArrowLeftIcon, createListIcon } from '@/core/icons/promptManagerIcons';
import { createCollapseToggle } from '@/core/ui/collapse/toggle';
import { getCachedLanguage, getTranslationSync } from '@/utils/i18n';

import type messages from './messages/en.json';
import type { OutlineEntry } from './parse';

type OutlineMessageKey = keyof typeof messages;
declare module '@/utils/translations' {
  interface PrimitiveMessages {
    answerOutline: typeof messages;
  }
}
export const outlineText = (key: OutlineMessageKey) => getTranslationSync(key);

export function createOutlineView(doc: Document, jump: (entry: OutlineEntry) => void) {
  const root = doc.createElement('div');
  root.className = 'gv-answer-outline';
  const list = doc.createElement('ul');
  list.id = `gv-answer-outline-${crypto.randomUUID()}`;
  list.className = 'gv-answer-outline-list';
  list.hidden = true;
  const heading = doc.createElement('span');
  const count = doc.createElement('span');
  count.className = 'gv-answer-outline-count';
  const icon = createListIcon(16);
  icon.setAttribute('aria-hidden', 'true');
  const caret = createChevronRightIcon(14);
  caret.classList.add('gv-answer-outline-caret');
  caret.setAttribute('aria-hidden', 'true');
  const toggle = createCollapseToggle(doc, 'gv-answer-outline-toggle', () => {
    list.hidden = !list.hidden;
    list.toggleAttribute('inert', list.hidden);
    toggle.setAttribute('aria-expanded', String(!list.hidden));
  });
  toggle.setAttribute('aria-expanded', 'false');
  toggle.setAttribute('aria-controls', list.id);
  list.setAttribute('inert', '');
  toggle.append(icon, heading, count, caret);
  root.append(toggle, list);
  let entries: readonly OutlineEntry[] = [];

  function relabel() {
    const title = outlineText('answerOutlineTitle');
    heading.textContent = title;
    const formatted = new Intl.NumberFormat(getCachedLanguage()?.replace('_', '-')).format(
      entries.length,
    );
    count.textContent = outlineText('answerOutlineCount').replace('{count}', formatted);
    list.setAttribute('aria-label', title);
  }

  return {
    root,
    relabel,
    update(next: readonly OutlineEntry[]) {
      if (
        entries.length === next.length &&
        entries.every(
          (entry, i) =>
            next[i].target === entry.target &&
            next[i].title === entry.title &&
            next[i].level === entry.level,
        )
      )
        return;
      const focused = list.contains(doc.activeElement)
        ? entries[
            [...list.querySelectorAll('button')].indexOf(doc.activeElement as HTMLButtonElement)
          ]?.target
        : null;
      entries = next;
      relabel();
      list.replaceChildren();
      const base = Math.min(...entries.map(({ level }) => level));
      let restoreFocus: HTMLButtonElement | undefined;
      for (const entry of entries) {
        const item = doc.createElement('li');
        const button = doc.createElement('button');
        button.type = 'button';
        const title = doc.createElement('span');
        title.textContent = entry.title;
        const arrow = createArrowLeftIcon(14);
        arrow.classList.add('gv-answer-outline-jump');
        arrow.setAttribute('aria-hidden', 'true');
        button.append(title, arrow);
        item.style.paddingInlineStart = `${(entry.level - base) * 0.75}rem`;
        button.addEventListener('click', () => {
          if (entries.includes(entry)) jump(entry);
        });
        item.append(button);
        list.append(item);
        if (entry.target === focused) restoreFocus = button;
      }
      if (focused) (restoreFocus ?? toggle).focus({ preventScroll: true });
    },
  };
}
