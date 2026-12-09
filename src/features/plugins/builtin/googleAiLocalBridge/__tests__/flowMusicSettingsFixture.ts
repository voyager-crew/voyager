/**
 * Flow Music's Chat settings as the live page renders them (2026-12-09): a
 * Radix menu that opens on pointerdown, with Instrument / Ghostwriter /
 * Producer items whose submenus open on click and whose current choice is
 * the item's trailing text. Choosing closes every menu.
 */
export interface FlowMusicSettingsState {
  instrument: string;
  ghostwriter: string;
  producer: string;
}

const SUBMENUS: Readonly<Record<keyof FlowMusicSettingsState, readonly [string, string][]>> = {
  instrument: [
    ['Lyria 3.5', 'Top performing, flagship model'],
    ['Lyria 3 Pro', 'Legacy model'],
  ],
  ghostwriter: [
    ['Standard', 'Fast creative writing'],
    ['Pro', 'Deep thinking lyric composition'],
  ],
  producer: [
    ['Standard', 'Best quality, strongest reasoning'],
    ['Fast', 'Faster replies'],
  ],
};

const TITLES: Readonly<Record<keyof FlowMusicSettingsState, [string, string]>> = {
  instrument: ['Instrument', 'Frontier music models'],
  ghostwriter: ['Ghostwriter', 'World class lyric writing'],
  producer: ['Producer', 'Standard or fast thinking'],
};

export function mountFlowMusicSettingsMenu(
  trigger: HTMLElement,
  initial: Partial<FlowMusicSettingsState> = {},
): FlowMusicSettingsState {
  const state: FlowMusicSettingsState = {
    instrument: 'Lyria 3.5',
    ghostwriter: 'Standard',
    producer: 'Standard',
    ...initial,
  };
  const closeAll = () => {
    for (const menu of document.querySelectorAll('[role="menu"]')) menu.remove();
    trigger.setAttribute('aria-expanded', 'false');
  };
  const openSub = (key: keyof FlowMusicSettingsState, parent: HTMLElement) => {
    document.querySelector('[data-sub]')?.remove();
    parent.setAttribute('data-state', 'open');
    const sub = document.createElement('div');
    sub.setAttribute('role', 'menu');
    sub.setAttribute('data-sub', key);
    for (const [name, about] of SUBMENUS[key]) {
      const item = document.createElement('div');
      item.setAttribute('role', 'menuitem');
      item.innerHTML = `<span>${name}</span><span>${about}</span>`;
      item.addEventListener('click', () => {
        state[key] = name;
        closeAll();
      });
      sub.appendChild(item);
    }
    document.body.appendChild(sub);
  };
  trigger.addEventListener('pointerdown', () => {
    if (document.querySelector('[role="menu"]')) return;
    trigger.setAttribute('aria-expanded', 'true');
    const menu = document.createElement('div');
    menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-label', 'Chat settings');
    menu.innerHTML = '<div role="menuitem">Customize Producer</div>';
    for (const key of Object.keys(TITLES) as (keyof FlowMusicSettingsState)[]) {
      const item = document.createElement('div');
      item.setAttribute('role', 'menuitem');
      item.setAttribute('aria-haspopup', 'menu');
      item.setAttribute('data-state', 'closed');
      item.innerHTML = `<div><span>${TITLES[key][0]}</span><span>${TITLES[key][1]}</span></div><span>${state[key]}</span>`;
      item.addEventListener('click', () => openSub(key, item));
      menu.appendChild(item);
    }
    document.body.appendChild(menu);
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') closeAll();
  });
  return state;
}
