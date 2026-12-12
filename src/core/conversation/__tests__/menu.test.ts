import { afterEach, expect, it } from 'vitest';

import { readOwnedMenu } from '../menu';

afterEach(() => document.body.replaceChildren());

function fixture(attributes: string, html: string) {
  document.body.innerHTML = `<button id="row:1" ${attributes}></button>${html}`;
  return document.querySelector('button')!;
}

it('recognizes a unique portaled menu in a controlled wrapper and rejects a nested ambiguous menu', () => {
  const trigger = fixture(
    'aria-expanded="true" aria-controls="popup" aria-owns="popup"',
    '<div role="menu"></div><div id="popup"><div hidden role="menu"></div><div id="choice" role="menu"></div></div>',
  );
  const menu = document.getElementById('choice')!;
  expect(readOwnedMenu(trigger)).toBe(menu);
  menu.innerHTML = '<div role="menu"></div>';
  expect(readOwnedMenu(trigger)).toBeNull();
  menu.replaceChildren();
  trigger.setAttribute('aria-owns', 'other');
  expect(readOwnedMenu(trigger)).toBeNull();
  trigger.remove();
  expect(readOwnedMenu(trigger)).toBeNull();
});

it('uses the row menu label for a press-open menu that keeps aria-expanded false', () => {
  const trigger = fixture(
    'aria-expanded="false"',
    '<div role="menu" data-open aria-labelledby="row:1"></div>',
  );
  const spec = { menu: '[role="menu"][data-open]', open: 'press' };
  expect(readOwnedMenu(trigger)).toBeNull();
  expect(readOwnedMenu(trigger, spec)).toBe(trigger.nextElementSibling);
  trigger.nextElementSibling?.setAttribute('aria-labelledby', 'other');
  expect(readOwnedMenu(trigger, spec)).toBeNull();
});

it('pairs a press menu through its own row’s aria-owns portal, never by title alone', () => {
  document.body.innerHTML = `
    <li><button aria-haspopup="menu" aria-label="More options for A" aria-expanded="true"></button></li>
    <li><button aria-haspopup="menu" aria-label="More options for A"></button>
      <span><span aria-owns="popup"></span></span></li>
    <div id="popup"><div role="menu" data-open aria-label="More options for A"></div></div>`;
  const trigger = document.querySelector('button')!;
  const menu = document.querySelector('[role="menu"]')!;
  const relay = document.querySelector('[aria-owns]')!;
  const spec = { menu: '[role="menu"][data-open]', open: 'press' };
  const read = () => readOwnedMenu(trigger, spec, 'li');
  expect(read()).toBeNull();
  trigger.after(relay.parentElement!);
  expect(read()).toBe(menu);
  expect(readOwnedMenu(trigger)).toBeNull();
  trigger.setAttribute('aria-expanded', 'false');
  expect(read()).toBeNull();
  trigger.setAttribute('aria-expanded', 'true');
  const other = document.querySelectorAll('button')[1];
  other.setAttribute('aria-controls', 'popup');
  expect(read()).toBeNull();
  other.removeAttribute('aria-controls');
  menu.setAttribute('aria-labelledby', 'someone-else');
  expect(read()).toBeNull();
  menu.removeAttribute('aria-labelledby');
  menu.after(menu.cloneNode(true));
  expect(read()).toBeNull();
});

it.each(['hidden', 'inert', 'style="visibility:hidden"', 'data-gv-layer', 'class="gv-panel"'])(
  'ignores a popup in a %s container',
  (attribute) => {
    const trigger = fixture(
      'aria-controls="popup"',
      `<div ${attribute}><div id="popup" role="listbox"></div></div>`,
    );
    expect(readOwnedMenu(trigger)).toBeNull();
  },
);
