// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://gemini.google.com/app" }
import { afterEach, describe, expect, it } from 'vitest';

import { geminiComposerRootOf, isGeminiComposerElement } from '../composer/controls';

afterEach(() => {
  document.body.innerHTML = '';
});

function mount(html: string): { field: HTMLElement; send: HTMLElement } {
  document.body.innerHTML = html;
  return {
    field: document.querySelector<HTMLElement>('[contenteditable], textarea')!,
    send: document.querySelector<HTMLElement>('button')!,
  };
}

describe('Gemini composer root', () => {
  it('climbs past the editor-only .text-input-field to the Angular owner holding Send', () => {
    const { field, send } = mount(
      `<input-area-v2><div class="text-input-field"><div class="ql-editor" contenteditable="true" role="textbox"></div></div>
       <div class="trailing-actions"><button aria-label="Send message"></button></div></input-area-v2>`,
    );
    const root = geminiComposerRootOf(field);
    expect(root.tagName).toBe('INPUT-AREA-V2');
    expect(root.contains(send)).toBe(true);
  });

  it('keeps .input-area-container as an outer composer root', () => {
    const { field, send } = mount(
      `<div class="input-area-container"><div class="text-input-field"><div class="ql-editor" contenteditable="true" role="textbox"></div></div>
       <button aria-label="Send message"></button></div>`,
    );
    const root = geminiComposerRootOf(field);
    expect(root.classList.contains('input-area-container')).toBe(true);
    expect(root.contains(send)).toBe(true);
    expect(isGeminiComposerElement(send)).toBe(true);
  });

  it('uses the React composer dock as the root', () => {
    const { field, send } = mount(
      `<div data-chat-composer-dock><div><div contenteditable="true" role="textbox"></div></div>
       <div><button aria-label="Send message"></button></div></div>`,
    );
    const root = geminiComposerRootOf(field);
    expect(root.hasAttribute('data-chat-composer-dock')).toBe(true);
    expect(root.contains(send)).toBe(true);
  });
});
