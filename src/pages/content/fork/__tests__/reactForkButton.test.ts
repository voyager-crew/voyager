// @vitest-environment-options { "url": "https://gemini.google.com/app/conv-source" }
import './forkPage';
import { describe, expect, it, vi } from 'vitest';

import {
  chatArticle,
  mountConversation,
  turn,
} from '../../timestamp/__tests__/reactTimestampFixture';
import { mountFork } from './forkPage';

/**
 * jsdom has no hover state, so each `:hover` in the stylesheet Voyager injected is
 * rewritten to a class, toggled on one ancestor of the button at a time.
 */
function revealOnHover(button: HTMLElement): {
  revealedBy: string[];
  revealRule: string;
  ancestors: string;
} {
  const sheet = (document.getElementById('gemini-voyager-fork-style') as HTMLStyleElement).sheet!;
  let revealRule = '';
  for (const rule of Array.from(sheet.cssRules)) {
    if (!(rule instanceof CSSStyleRule) || !rule.selectorText.includes(':hover')) continue;
    if (rule.selectorText.includes('.gv-fork-btn:focus-visible')) revealRule = rule.selectorText;
    rule.selectorText = rule.selectorText.replaceAll(':hover', '.gv-hovered');
  }

  const revealedBy: string[] = [];
  const chain: string[] = [];
  for (let el: Element | null = button.parentElement; el; el = el.parentElement) {
    chain.push(describeElement(el));
    el.classList.add('gv-hovered');
    const style = getComputedStyle(button);
    if (style.visibility === 'visible' && style.pointerEvents === 'auto') {
      revealedBy.push(describeElement(el));
    }
    el.classList.remove('gv-hovered');
  }
  return { revealedBy, revealRule, ancestors: chain.join(' < ') };
}

function describeElement(el: Element): string {
  const id = el.id ? `#${el.id}` : '';
  const classes = el.classList.length ? `.${Array.from(el.classList).join('.')}` : '';
  return `${el.tagName.toLowerCase()}${id}${classes}`;
}

describe('fork button on the React frontend', () => {
  it('is revealed by hovering one of the prompts the user wrote', () => {
    mountConversation(chatArticle(turn('Explain monads', 'r_1111111111111111', null)));
    mountFork();
    vi.advanceTimersByTime(1000);

    const button = document.querySelector<HTMLElement>('.gv-fork-btn');
    expect(button, 'Voyager injects a fork button for the React prompt').not.toBeNull();

    // The bubble places it: beside the section, which spans the chat, it would sit off screen.
    expect(button!.parentElement?.dataset.testid).toBe('user-prompt-bubble');
    expect(getComputedStyle(button!).visibility, 'the button rests hidden').toBe('hidden');
    const { revealedBy, revealRule, ancestors } = revealOnHover(button!);
    expect(
      revealedBy.length,
      `no ancestor of the fork button reveals it on hover\nreveal rule: ${revealRule}\nbutton ancestors: ${ancestors}`,
    ).toBeGreaterThan(0);
  });

  it('control: the same hover simulation reveals it on the old frontend', () => {
    document.body.innerHTML = `<main>
      <div class="conversation-container" id="6060606060606060">
        <user-query><user-query-content><div class="user-query-bubble-with-background">Explain monads</div></user-query-content></user-query>
        <model-response><message-content>answer</message-content></model-response>
      </div></main>`;
    mountFork();
    vi.advanceTimersByTime(1000);

    const button = document.querySelector<HTMLElement>('.gv-fork-btn');
    expect(button, 'Voyager injects a fork button for the old prompt').not.toBeNull();
    const { revealedBy } = revealOnHover(button!);
    expect(revealedBy.length, 'hovering the prompt bubble reveals the button').toBeGreaterThan(0);
  });
});
