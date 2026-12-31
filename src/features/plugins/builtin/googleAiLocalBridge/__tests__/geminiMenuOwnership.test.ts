// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://gemini.google.com/app" }
import { afterEach, expect, it, vi } from 'vitest';

import { createGeminiOverlayMenuReader } from '../gemini/pageReaders';

function rect(left: number, top: number): DOMRect {
  return DOMRect.fromRect({ x: left, y: top, width: 100, height: 30 });
}

function menu(left: number, top: number, label: string): HTMLElement {
  const element = document.createElement('gem-popover-menu');
  element.setAttribute('role', 'menu');
  element.innerHTML = '<div role="menuitemradio"></div>';
  element.firstElementChild!.textContent = label;
  vi.spyOn(element, 'getBoundingClientRect').mockReturnValue(rect(left, top));
  document.body.append(element);
  return element;
}

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

it('chooses only the newly visible menu closest to the trigger', () => {
  const trigger = document.createElement('button');
  document.body.append(trigger);
  vi.spyOn(trigger, 'getBoundingClientRect').mockReturnValue(rect(100, 100));
  const read = createGeminiOverlayMenuReader();
  menu(900, 700, 'Unrelated menu');
  const owned = menu(100, 135, 'Model menu');
  expect(read('[role="menuitemradio"]', trigger)).toEqual([owned.firstElementChild]);
});

it('prefers a menu labelled by the trigger when another menu opens closer', () => {
  const trigger = document.createElement('button');
  trigger.id = 'model-trigger';
  document.body.append(trigger);
  vi.spyOn(trigger, 'getBoundingClientRect').mockReturnValue(rect(100, 100));
  const read = createGeminiOverlayMenuReader();
  menu(100, 135, 'Unrelated menu');
  const owned = menu(400, 200, 'Model menu');
  owned.setAttribute('aria-labelledby', trigger.id);
  expect(read('[role="menuitemradio"]', trigger)).toEqual([owned.firstElementChild]);
});

it.each([
  [
    'native model list',
    'panel',
    '<mat-action-list id="panel" class="gds-mode-switch-menu-list"></mat-action-list>',
  ],
  ['native popover', 'panel', '<gem-popover-menu id="panel"></gem-popover-menu>'],
  ['empty reference', '', '<div id="panel" role="menu"></div>'],
  [
    'title label',
    'panel',
    '<h2 id="heading">Models</h2><div id="panel" role="menu" aria-labelledby="heading"></div>',
  ],
])('reads a %s without taking an unrelated popup', (_name, controls, markup) => {
  document.body.innerHTML = '<button id="trigger" aria-expanded="true"></button>';
  const trigger = document.querySelector('button')!;
  trigger.setAttribute('aria-controls', controls);
  menu(120, 110, 'Unrelated');
  const read = createGeminiOverlayMenuReader();
  document.body.insertAdjacentHTML('beforeend', markup);
  const item = document.createElement('button');
  item.setAttribute('role', 'menuitemradio');
  document.getElementById('panel')!.append(item);
  expect(read('[role="menuitemradio"]', trigger)).toEqual([item]);
});

it('reads a fresh press-open menu without an explicit link even if expanded stays false', () => {
  document.body.innerHTML =
    '<gem-menu-item aria-haspopup="menu" aria-expanded="false"></gem-menu-item>';
  const trigger = document.querySelector<HTMLElement>('gem-menu-item')!;
  const read = createGeminiOverlayMenuReader();
  const owned = menu(10, 10, 'Pro');
  expect(read('[role="menuitemradio"]', trigger)).toEqual([owned.firstElementChild]);
});

it.each([
  '<mat-action-list class="gds-mode-switch-menu-list"></mat-action-list>',
  '<gem-popover-menu></gem-popover-menu>',
  '<div role="menu" aria-labelledby="heading"></div>',
  '<div role="listbox"></div>',
])('requires exactly one visible menu in the linked pane with %s', (markup) => {
  document.body.innerHTML = '<button id="trigger" aria-controls="pane"></button>';
  const trigger = document.querySelector('button')!;
  const read = createGeminiOverlayMenuReader();
  menu(0, 0, 'Unrelated');
  const pane = document.createElement('div');
  pane.id = 'pane';
  pane.className = 'cdk-overlay-pane';
  pane.innerHTML = '<h2 id="heading">Models</h2><div role="menu" hidden></div>' + markup;
  document.body.append(pane);
  const item = document.createElement('button');
  item.setAttribute('role', 'menuitemradio');
  pane.lastElementChild!.append(item);
  expect(read('[role="menuitemradio"]', trigger)).toEqual([item]);
  pane.append(menu(0, 0, 'Ambiguous'));
  expect(read('[role="menuitemradio"]', trigger)).toEqual([]);
});

it('rejects a controlled panel labelled by a different trigger', () => {
  document.body.innerHTML = `<button id="trigger" aria-controls="pane"></button><button id="other"></button>
    <div id="pane" class="cdk-overlay-pane" role="menu"><button role="menuitemradio"></button></div>`;
  const read = createGeminiOverlayMenuReader();
  const trigger = document.getElementById('trigger');
  expect(read('[role="menuitemradio"]', trigger)).toHaveLength(1);
  document.getElementById('pane')!.setAttribute('aria-labelledby', 'other');
  expect(read('[role="menuitemradio"]', trigger)).toEqual([]);
});

it.each([
  'aria-controls="missing"',
  'aria-controls="panel" aria-owns="other"',
  'aria-controls="panel" aria-expanded="false"',
])('fails closed on %s', (attributes) => {
  document.body.innerHTML = `<button ${attributes}></button>`;
  const trigger = document.querySelector('button')!;
  const read = createGeminiOverlayMenuReader();
  menu(100, 100, 'Wrong').id = 'other';
  menu(200, 100, 'Target').id = 'panel';
  expect(read('[role="menuitemradio"]', trigger)).toEqual([]);
});

it.each([
  '<div class="mat-mdc-menu-panel" role="menu"><div class="mat-mdc-menu-content"><mat-action-list class="gds-mode-switch-menu-list">ITEM</mat-action-list></div></div>',
  '<gem-popover-menu><gem-menu role="menu">ITEM</gem-menu></gem-popover-menu>',
])('recognizes a single nested native menu in a linked overlay %s', (html) => {
  document.body.innerHTML =
    '<button id="picker" aria-controls="pane"></button><gem-menu-item id="other">More</gem-menu-item>';
  const trigger = document.getElementById('picker');
  const read = createGeminiOverlayMenuReader();
  const pane = document.createElement('div');
  pane.id = 'pane';
  pane.className = 'cdk-overlay-pane';
  pane.innerHTML = html.replace('ITEM', '<button role="menuitemradio">Pro</button>');
  document.body.append(pane);
  const item = pane.querySelector('button')!;
  expect(read('[role="menuitemradio"]', trigger)).toEqual([item]);
  for (const layer of [pane, pane.firstElementChild!, item.parentElement!]) {
    layer.setAttribute('aria-labelledby', 'other');
    expect(read('[role="menuitemradio"]', trigger)).toEqual([]);
    layer.removeAttribute('aria-labelledby');
  }
});

it.each([
  '<gem-menu-item id="other"></gem-menu-item>',
  '<div role="menuitemradio" id="other"></div>',
  '<div role="menuitemcheckbox" id="other"></div>',
])('rejects a panel labelled by another menu trigger %s', (other) => {
  document.body.innerHTML = `<button id="picker" aria-controls="pane"></button>${other}
      <div id="pane"><gem-popover-menu aria-labelledby="other"><button role="menuitemradio">Foreign</button></gem-popover-menu></div>`;
  const read = createGeminiOverlayMenuReader();
  expect(read('[role="menuitemradio"]', document.getElementById('picker'))).toEqual([]);
});

it.each(['aria-controls', 'aria-owns'])(
  'never claims a fresh or reused menu owned by a different trigger via %s',
  (link) => {
    document.body.innerHTML =
      '<button id="picker" aria-expanded="false"></button><button id="other"></button>';
    const trigger = document.getElementById('picker');
    const other = document.getElementById('other')!;
    other.setAttribute(link, 'extra pane');
    const read = createGeminiOverlayMenuReader();
    document.body.insertAdjacentHTML(
      'beforeend',
      '<div class="cdk-overlay-pane" id="pane"><div role="menu" id="inner"><button role="menuitemradio">Foreign</button></div></div>',
    );
    expect(read('[role="menuitemradio"]', trigger)).toEqual([]);
    const own = menu(30, 30, 'Own');
    own.id = 'own';
    expect(read('[role="menuitemradio"]', trigger)).toEqual([own.firstElementChild]);
    other.setAttribute(link, 'own inner');
    expect(read('[role="menuitemradio"]', trigger)).toEqual([]);
  },
);

it('rejects sibling menus even when their popover itself matches the panel selector', () => {
  document.body.innerHTML = `<button id="picker" aria-controls="pane"></button>
    <gem-popover-menu id="pane">
      <div role="menu"><button role="menuitemradio">One</button></div>
      <div role="menu"><button role="menuitemradio">Two</button></div>
    </gem-popover-menu>`;
  const read = createGeminiOverlayMenuReader();
  expect(read('[role="menuitemradio"]', document.getElementById('picker'))).toEqual([]);
});

it('rechecks wrapper labels when a claimed popup is reused', () => {
  document.body.innerHTML =
    '<button id="picker"></button><gem-menu-item id="other"></gem-menu-item>';
  const trigger = document.getElementById('picker');
  const read = createGeminiOverlayMenuReader();
  document.body.insertAdjacentHTML(
    'beforeend',
    '<div class="cdk-overlay-pane"><div role="menu"><button role="menuitemradio">One</button></div></div>',
  );
  expect(read('[role="menuitemradio"]', trigger)).toHaveLength(1);
  document.querySelector('.cdk-overlay-pane')!.setAttribute('aria-labelledby', 'other');
  expect(read('[role="menuitemradio"]', trigger)).toEqual([]);
});

it('keeps reading a menu whose own item opens a submenu inside it (#1263)', () => {
  document.body.innerHTML = `<button id="picker" aria-controls="models" aria-expanded="true"></button>
    <button id="other"></button>
    <gem-menu id="models" role="menu">
      <gem-menu-item role="menuitemradio">Neon</gem-menu-item>
      <gem-menu-item role="menuitem" aria-controls="levels" aria-expanded="false">Thinking level</gem-menu-item>
    </gem-menu>`;
  const picker = document.getElementById('picker');
  const opener = document.querySelector<HTMLElement>('[aria-controls="levels"]')!;
  const read = createGeminiOverlayMenuReader();
  const labels = () => read('[role="menuitemradio"]', picker).map((item) => item.textContent);
  expect(labels()).toEqual(['Neon']);
  read.captureSubmenu(opener);
  opener.setAttribute('aria-expanded', 'true');
  document.getElementById('models')!.insertAdjacentHTML(
    'beforeend',
    `<div class="cdk-overlay-popover"><div class="cdk-overlay-pane"><gem-menu id="levels" role="menu">
      <gem-menu-item role="menuitemradio">Low</gem-menu-item>
      <gem-menu-item role="menuitemradio">High</gem-menu-item>
    </gem-menu></div></div>`,
  );
  expect(labels()).toEqual(['Neon', 'Low', 'High']);
  // A submenu that another control also claims stays off limits.
  document.getElementById('other')!.setAttribute('aria-owns', 'levels');
  expect(labels()).toEqual([]);
});
