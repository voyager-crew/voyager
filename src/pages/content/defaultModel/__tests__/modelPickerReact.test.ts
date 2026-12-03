/**
 * The default model star and auto-apply on Gemini's React interface (#1113).
 * The trigger and composer come from the reporter's picks; the open menu's
 * markup is NOT known, so the menu here is a plain WAI-ARIA menu (role=menu,
 * radio rows, groups) portaled to the body, the shape the generic path
 * assumes. These tests prove that path, not Gemini's real menu.
 */
import { describe, expect, it, vi } from 'vitest';

import { toastDriver } from '@/tests/toastDriver';

import { setupModelLockerTests } from './modelLockerHarness';

/** The React composer: form > trigger + Lexical prompt input. */
function mountReactComposer(pill = 'Fast'): HTMLButtonElement {
  document.body.insertAdjacentHTML(
    'beforeend',
    `<main><div data-chat-composer-dock data-composer-backing><div><div><form>
      <div data-ve-uid><div><div role="textbox" data-test-id="prompt-input" data-lexical-editor="true" contenteditable="true"><p><br></p></div></div>
        <div><span><button id="trigger" type="button" data-test-id="bard-mode-menu-button" aria-haspopup="menu" aria-expanded="false" data-base-ui-tooltip-trigger><span><bdi>${pill}</bdi></span></button></span></div>
      </div>
    </form></div></div></div></main>`,
  );
  return document.getElementById('trigger') as HTMLButtonElement;
}

function row(name: string, checked = false, role = 'menuitemradio'): string {
  return `<div role="${role}" aria-checked="${checked}" tabindex="-1"><span aria-hidden="true">check</span><div><span>${name}</span><span>About ${name}</span></div></div>`;
}

/** A Base UI style menu, portaled to the body, with a model group and a thinking group. */
function openReactMenu(trigger: HTMLElement, { controls = true, selected = 'Fast' } = {}) {
  document.body.insertAdjacentHTML(
    'beforeend',
    `<div data-base-ui-portal><div data-base-ui-positioner><div id="model-menu" role="menu">
      <div role="group">${row('Fast', selected === 'Fast')}${row('Pro', selected === 'Pro')}</div>
      <div role="group">${row('Standard', true)}${row('Extended')}</div>
      <div role="menuitem" aria-haspopup="menu"><span>More models</span></div>
    </div></div></div>`,
  );
  if (controls) trigger.setAttribute('aria-controls', 'model-menu');
  trigger.setAttribute('aria-expanded', 'true');
  const menu = document.getElementById('model-menu')!;
  const rows = Object.fromEntries(
    Array.from(menu.querySelectorAll<HTMLElement>('[role^="menuitem"]')).map((item) => [
      item.textContent!.replace('check', '').trim().split('About')[0].trim(),
      item,
    ]),
  );
  return { menu, rows };
}

describe('Default model on the React interface (#1113, unverified menu shape)', () => {
  const { startStars, startAutoApply, mockSyncGet } = setupModelLockerTests();

  it('stars the model rows of the menu the trigger opened, not thinking levels or submenus', async () => {
    const trigger = mountReactComposer();
    await startStars();
    const { rows } = openReactMenu(trigger);
    await vi.advanceTimersByTimeAsync(200);

    const starred = (name: string) => rows[name].querySelector('.gv-default-star-btn') !== null;
    expect(starred('Fast')).toBe(true);
    expect(starred('Pro')).toBe(true);
    expect(starred('Standard')).toBe(false);
    expect(starred('Extended')).toBe(false);
    expect(starred('More models')).toBe(false);

    rows.Pro.querySelector<HTMLButtonElement>('.gv-default-star-btn')!.click();
    await vi.advanceTimersByTimeAsync(0);
    // The name is the row's first visible text: no icon glyph, no description.
    expect(toastDriver.messages()).toEqual(['defaultModelSet:Pro']);
  });

  it('accepts a menu without aria-controls only when it is the one open menu', async () => {
    const trigger = mountReactComposer();
    await startStars();
    const { rows } = openReactMenu(trigger, { controls: false });
    await vi.advanceTimersByTimeAsync(200);
    expect(rows.Pro.querySelector('.gv-default-star-btn')).not.toBeNull();
  });

  it('stars nothing when another menu is open beside it or the trigger is not expanded', async () => {
    const trigger = mountReactComposer();
    await startStars();
    document.body.insertAdjacentHTML(
      'beforeend',
      `<div role="menu"><div role="menuitem"><span>Share</span></div></div>`,
    );
    const { rows } = openReactMenu(trigger, { controls: false });
    await vi.advanceTimersByTimeAsync(200);
    expect(document.querySelector('.gv-default-star-btn')).toBeNull();

    // A menu that opens without the picker's trigger expanding is not the model menu.
    document.body.lastElementChild!.remove();
    document.querySelector('[role="menu"]')!.remove();
    trigger.setAttribute('aria-expanded', 'false');
    document.body.insertAdjacentHTML('beforeend', `<div role="menu">${row('Pro')}</div>`);
    await vi.advanceTimersByTimeAsync(200);
    expect(document.querySelector('.gv-default-star-btn')).toBeNull();
    expect(rows.Pro.isConnected).toBe(false);
  });

  it('auto-applies the default by clicking its row in the opened menu', async () => {
    mockSyncGet({ gvDefaultModel: 'Pro' });
    history.replaceState({}, '', '/u/0/app?hl=en');
    const trigger = mountReactComposer('Fast');
    let pro: HTMLElement | null = null;
    vi.spyOn(trigger, 'click').mockImplementation(() => {
      pro = openReactMenu(trigger).rows.Pro;
      vi.spyOn(pro, 'click').mockImplementation(() => {});
    });

    await startAutoApply();
    await vi.advanceTimersByTimeAsync(1500);

    expect(trigger.click).toHaveBeenCalledTimes(1);
    expect(pro!.click).toHaveBeenCalledTimes(1);
  });

  it('closes the menu with Escape when the default is already selected', async () => {
    mockSyncGet({ gvDefaultModel: 'Pro' });
    history.replaceState({}, '', '/u/0/app?hl=en');
    // A pill that does not read as the default makes the picker confirm in the menu.
    const trigger = mountReactComposer('2.5');
    const escapes: string[] = [];
    vi.spyOn(trigger, 'click').mockImplementation(() => {
      const { menu, rows } = openReactMenu(trigger, { selected: 'Pro' });
      vi.spyOn(rows.Pro, 'click').mockImplementation(() => {});
      menu.addEventListener('keydown', (event) => escapes.push(event.key));
    });

    await startAutoApply();
    await vi.advanceTimersByTimeAsync(1500);

    expect(trigger.click).toHaveBeenCalledTimes(1);
    expect(
      document.getElementById('model-menu')!.querySelector('[aria-checked="true"]'),
    ).not.toBeNull();
    expect(escapes).toContain('Escape');
  });
});
