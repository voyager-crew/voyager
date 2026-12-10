/**
 * Flow Music's Chat settings menu (`button[aria-label="Chat settings"]`):
 * a `[role="menu"]` whose Instrument, Ghostwriter and Producer items each
 * open a submenu (a second `[role="menu"]`). An item shows its current
 * choice as trailing text; choices carry no `aria-checked`.
 */
import { isRendered, normalizeForCompare, pressEscape, queryAll } from '../../shared/domUtils';
import { budgetRemaining, type OpContext } from '../../shared/opContext';

const MENU_TIMEOUT_MS = 4_000;

export type FlowMusicSetting = 'instrument' | 'ghostwriter' | 'producer';

const SETTING_RE: Readonly<Record<FlowMusicSetting, RegExp>> = {
  instrument: /^instrument\b/i,
  ghostwriter: /^ghostwriter\b/i,
  producer: /^producer\b/i,
};

/** Text with a space between elements: the menu puts title, blurb and choice in adjacent spans. */
function itemText(item: Element): string {
  const parts: string[] = [];
  const walk = (node: Node): void => {
    if (node.nodeType === Node.TEXT_NODE) {
      parts.push(node.nodeValue ?? '');
      return;
    }
    if (!(node instanceof Element)) return;
    if (node.tagName.toLowerCase() === 'svg' || node.getAttribute('aria-hidden') === 'true') return;
    for (const child of Array.from(node.childNodes)) walk(child);
    parts.push(' ');
  };
  walk(item);
  return normalizeForCompare(parts.join(' '));
}

function menus(): HTMLElement[] {
  return queryAll<HTMLElement>(document, '[role="menu"]').filter(isRendered);
}

/**
 * The menu the Chat settings button opened: Radix labels it with the button's
 * id. Another open menu (the account menu can be open on load) is never it.
 */
export function findSettingsMenu(trigger: HTMLElement): HTMLElement | null {
  const open = menus();
  const byTrigger = trigger.id
    ? open.find((menu) => menu.getAttribute('aria-labelledby') === trigger.id)
    : undefined;
  return (
    byTrigger ??
    open.find((menu) => /chat settings/i.test(menu.getAttribute('aria-label') ?? '')) ??
    open.find((menu) => findSettingItem(menu, 'instrument') !== null) ??
    null
  );
}

function menuItems(menu: ParentNode): HTMLElement[] {
  return queryAll<HTMLElement>(menu, '[role="menuitem"], [role="menuitemradio"]').filter(
    isRendered,
  );
}

/** A choice's name: its first labelled child ("Lyria 3.5"), or its text before a dash. */
export function choiceName(item: Element): string {
  const first = Array.from(item.querySelectorAll('span, div, p')).find(
    (el) => el.children.length === 0 && normalizeForCompare(el.textContent ?? '') !== '',
  );
  const text = first ? first.textContent : itemText(item).split(/\s[—–-]\s/)[0];
  return normalizeForCompare(text ?? '');
}

export function nameMatches(name: string, wanted: string): boolean {
  const have = name.toLowerCase();
  const want = normalizeForCompare(wanted).toLowerCase();
  if (have === want) return true;
  // "lyria 3" names Lyria 3 Pro's prefix, never Lyria 3.5's.
  return have.startsWith(want) && /^\s/.test(have.slice(want.length));
}

/** Radix menus open on pointerdown; a plain click is the fallback. */
async function press(
  ctx: OpContext,
  element: HTMLElement,
  opened: () => boolean,
): Promise<boolean> {
  const Pointer = typeof PointerEvent === 'function' ? PointerEvent : MouseEvent;
  ctx.dispatch(
    element,
    new Pointer('pointerdown', {
      bubbles: true,
      button: 0,
      pointerType: 'mouse',
    } as PointerEventInit),
  );
  const quick = await ctx.waitFor(() => (opened() ? true : null), {
    timeoutMs: budgetRemaining(ctx, 400),
  });
  if (quick) return true;
  ctx.click(element);
  const later = await ctx.waitFor(() => (opened() ? true : null), {
    timeoutMs: budgetRemaining(ctx, MENU_TIMEOUT_MS),
  });
  return later === true;
}

export async function openSettingsMenu(ctx: OpContext, trigger: HTMLElement): Promise<HTMLElement> {
  const existing = findSettingsMenu(trigger);
  if (existing) return existing;
  // Another open menu would swallow the press, or be mistaken for this one.
  await closeSettingsMenu(ctx);
  if (!(await press(ctx, trigger, () => findSettingsMenu(trigger) !== null))) {
    ctx.fail('menu-not-found', 'Flow Music Chat settings did not open.');
  }
  return (
    findSettingsMenu(trigger) ?? ctx.fail('menu-not-found', 'Flow Music Chat settings closed.')
  );
}

export async function closeSettingsMenu(ctx: OpContext): Promise<void> {
  for (let round = 0; round < 3 && menus().length > 0; round += 1) {
    pressEscape(document);
    await ctx.waitFor(() => (menus().length === 0 ? true : null), {
      timeoutMs: budgetRemaining(ctx, 600),
    });
  }
}

export function findSettingItem(menu: ParentNode, setting: FlowMusicSetting): HTMLElement | null {
  return menuItems(menu).find((item) => SETTING_RE[setting].test(itemText(item))) ?? null;
}

/** The submenu a setting item opened: a menu other than the root. */
async function openSubmenu(
  ctx: OpContext,
  root: HTMLElement,
  item: HTMLElement,
): Promise<HTMLElement> {
  const sub = (): HTMLElement | null => menus().find((menu) => menu !== root) ?? null;
  if (!sub()) {
    ctx.click(item);
    const opened = await ctx.waitFor(sub, { timeoutMs: budgetRemaining(ctx, 1_500) });
    if (!opened) {
      ctx.dispatch(
        item,
        new KeyboardEvent('keydown', { key: 'ArrowRight', code: 'ArrowRight', bubbles: true }),
      );
    }
  }
  const menu = await ctx.waitFor(sub, { timeoutMs: budgetRemaining(ctx, MENU_TIMEOUT_MS) });
  return menu ?? ctx.fail('menu-not-found', 'A Flow Music settings submenu did not open.');
}

export interface SettingRead {
  readonly current: string | null;
  readonly choices: readonly string[];
}

/** The setting's current choice, from the item's trailing text, among the submenu's choices. */
function currentOf(item: HTMLElement, choices: readonly string[]): string | null {
  const text = itemText(item).toLowerCase();
  const sorted = [...choices].sort((a, b) => b.length - a.length);
  return sorted.find((choice) => text.endsWith(choice.toLowerCase())) ?? null;
}

/**
 * Pick `wanted` in `setting`'s submenu; refuses `model-not-found` with the
 * choices when none matches. Returns the choice shown before and whether it changed.
 */
export async function chooseSetting(
  ctx: OpContext,
  trigger: HTMLElement,
  setting: FlowMusicSetting,
  wanted: string,
): Promise<{ readonly before: string | null; readonly changed: boolean }> {
  const root = await openSettingsMenu(ctx, trigger);
  const item =
    findSettingItem(root, setting) ??
    ctx.fail('menu-not-found', `Flow Music Chat settings have no ${setting} item.`);
  const submenu = await openSubmenu(ctx, root, item);
  const options = menuItems(submenu);
  const choices = options.map(choiceName);
  const before = currentOf(item, choices);
  const index = choices.findIndex((name) => nameMatches(name, wanted));
  if (index < 0) {
    await closeSettingsMenu(ctx);
    return ctx.fail('model-not-found', `Flow Music has no ${setting} "${wanted}".`, {
      setting,
      available: choices,
    });
  }
  if (before !== null && before === choices[index]) {
    await closeSettingsMenu(ctx);
    return { before, changed: false };
  }
  ctx.click(options[index]);
  await closeSettingsMenu(ctx);
  const after = await readSetting(ctx, trigger, setting);
  if (after.current !== choices[index]) {
    ctx.fail('unverified', `Flow Music did not switch ${setting} to "${choices[index]}".`, {
      shown: after.current,
    });
  }
  return { before, changed: true };
}

export async function readSetting(
  ctx: OpContext,
  trigger: HTMLElement,
  setting: FlowMusicSetting,
): Promise<SettingRead> {
  const root = await openSettingsMenu(ctx, trigger);
  const item = findSettingItem(root, setting);
  if (!item) {
    await closeSettingsMenu(ctx);
    return { current: null, choices: [] };
  }
  const submenu = await openSubmenu(ctx, root, item);
  const choices = menuItems(submenu).map(choiceName);
  const current = currentOf(item, choices);
  await closeSettingsMenu(ctx);
  return { current, choices };
}
