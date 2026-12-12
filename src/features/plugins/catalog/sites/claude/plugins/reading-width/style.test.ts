import { expect, it } from 'vitest';

import { elementValue, injectStyleText } from '@/tests/pseudoElementPaint';

import css from './style.css?raw';

it('lets Claude size the transcript and composer together, with legacy caps limited to the chat', () => {
  const cleanup = injectStyleText(css);
  document.body.innerHTML = `<main class="gv-plugin-claude-readable">
    <aside><div class="max-w-3xl"></div></aside>
    <div data-autoscroll-container="true">
      <div data-testid="transcript-row"><article data-transcript-row><div data-cds="UserMessage"></div></article></div>
      <div data-chat-input-container></div>
      <div id="legacy"><div class="max-w-3xl"></div></div>
    </div>
  </main>`;
  const rule = (selector: string, key = 'max-width') =>
    elementValue(document.querySelector(selector)!, key);
  try {
    expect(rule('[data-autoscroll-container]', '--transcript-width')).toBe(
      'var(--gv-plugin-reading-width, 768px)',
    );
    expect(rule('[data-cds]', 'align-items')).toBe('flex-start');
    expect(rule('#legacy > div')).toBe('var(--gv-plugin-reading-width, 768px)');
    expect(rule('#legacy')).toContain('2.5rem');
    expect(rule('aside > div')).toBeNull();
    expect(rule('aside')).toBeNull();
  } finally {
    cleanup();
    document.body.replaceChildren();
  }
});
