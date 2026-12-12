/**
 * Gemini's React model menu (#1113) as the reporter's 2.4.0 snapshot showed
 * it (three radio model rows, a separator, then one submenu opener for the
 * thinking level), plus a thinking submenu that has NEVER been seen: a plain
 * Base UI / WAI-ARIA submenu portaled to the body with radio rows. Tests on
 * this fixture prove the generic path, not Gemini's real submenu.
 */

/** The React composer: form > trigger + Lexical prompt input. */
export function mountReactComposer(pill = 'Neon'): HTMLButtonElement {
  document.body.insertAdjacentHTML(
    'beforeend',
    `<main><div data-chat-composer-dock><form>
      <div data-ve-uid><div role="textbox" data-test-id="prompt-input" data-lexical-editor="true" contenteditable="true"><p><br></p></div>
        <div><span><button id="trigger" type="button" data-test-id="bard-mode-menu-button" aria-haspopup="menu" aria-expanded="false" data-base-ui-tooltip-trigger><span><bdi>${pill}</bdi></span></button></span></div>
      </div></form></div></main>`,
  );
  const trigger = document.getElementById('trigger');
  if (!(trigger instanceof HTMLButtonElement)) throw new Error('Missing model trigger');
  return trigger;
}

function fixtureNode(id: string): HTMLElement {
  const element = document.getElementById(id);
  if (!element) throw new Error('Missing fixture node ' + id);
  return element;
}

function modelRow(name: string, checked: boolean): string {
  return `<div role="menuitemradio" aria-checked="${checked}" data-test-id="bard-mode-option" data-ve-uid tabindex="-1"><div data-base-ui-tooltip-trigger><div>${name}</div><div>About ${name}</div></div></div>`;
}

/** The open model menu from the snapshot skeleton. */
export function openModelMenu(trigger: HTMLElement, { controls = true } = {}) {
  document.body.insertAdjacentHTML(
    'beforeend',
    `<div data-base-ui-portal id="model-portal"><div id="model-menu" role="menu" data-side="top" data-align="end" data-open data-base-ui-focusable data-rootownerid>
      ${modelRow('Neon', true)}${modelRow('Argon', false)}${modelRow('Xenon', false)}
      <div role="separator" data-orientation="horizontal"></div>
      <div id="thinking-row" role="menuitem" data-ve-uid aria-haspopup="menu" aria-expanded="false" tabindex="-1"><div data-base-ui-tooltip-trigger><div>Thinking</div><div>High</div><div aria-hidden="true">chevron_right</div></div></div>
    </div></div>`,
  );
  if (controls) trigger.setAttribute('aria-controls', 'model-menu');
  trigger.setAttribute('aria-expanded', 'true');
  return {
    menu: fixtureNode('model-menu'),
    row: fixtureNode('thinking-row'),
  };
}

export type LevelRow = { label: string; checked?: boolean; role?: string; popup?: boolean };

/** The thinking submenu, portaled; the row turns expanded. */
export function openThinkingSubmenu(
  row: HTMLElement,
  levels: LevelRow[] = [{ label: 'Low' }, { label: 'Medium' }, { label: 'High', checked: true }],
  { controls = true } = {},
) {
  const rows = levels
    .map(
      ({ label, checked = false, role = 'menuitemradio', popup = false }) =>
        `<div role="${role}" aria-checked="${checked}"${popup ? ' aria-haspopup="menu"' : ''} tabindex="-1"><div><span aria-hidden="true">check</span><div>${label}</div><div>About ${label}</div></div></div>`,
    )
    .join('');
  document.body.insertAdjacentHTML(
    'beforeend',
    `<div data-base-ui-portal id="thinking-portal"><div id="thinking-menu" role="menu" data-side="right" data-open>${rows}</div></div>`,
  );
  if (controls) row.setAttribute('aria-controls', 'thinking-menu');
  row.setAttribute('aria-expanded', 'true');
  const submenu = fixtureNode('thinking-menu');
  const byLabel = Object.fromEntries(
    Array.from(submenu.querySelectorAll<HTMLElement>('[role^="menuitem"]')).map((item, index) => [
      levels[index].label,
      item,
    ]),
  );
  return { submenu, rows: byLabel };
}

export const starOf = (item: HTMLElement) =>
  item.querySelector<HTMLButtonElement>('.gv-default-star-btn');
export const isStarred = (item: HTMLElement) => starOf(item)?.classList.contains('is-default');
