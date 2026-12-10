/**
 * Flow's settings popover (`设置触发器`): opening and closing it, finding its
 * options, the dropdowns nested in it (model family, aspect ratio) and the
 * Length slider. A choice it cannot make closes the popover before failing,
 * so `model.select` reads as a list of choices.
 */
import type { ErrorCode } from '@/features/bridge/protocol';

import {
  isRendered,
  isVisuallyVisible,
  isVoyagerUiElement,
  normalizeForCompare,
  pressEscape,
  queryAll,
} from '../../shared/domUtils';
import { budgetRemaining } from '../../shared/opContext';
import type { SiteOpContext } from '../../shared/runtime';
import { visibleOptionText } from '../../shared/siteHelpers';
import { slideLength } from './durationSlider';

type Ctx = SiteOpContext['ctx'];

const MENU_TIMEOUT_MS = 5_000;

export type OptionMatch = (label: string, el: HTMLElement) => boolean;

/** A dropdown inside the popover whose own label shows the current choice. */
type SettingsMenu = 'model' | 'aspectRatio';

/** Where a choice may be found when no popover option matches. */
type Choice =
  | { readonly kind: 'option'; readonly match: OptionMatch }
  | { readonly kind: 'menu'; readonly match: OptionMatch; readonly menu: SettingsMenu }
  | { readonly kind: 'length'; readonly match: OptionMatch; readonly seconds: number | null }
  | { readonly kind: 'element'; readonly element: HTMLElement | undefined };

interface Refusal {
  readonly code: ErrorCode;
  readonly message: string;
  readonly details?: Readonly<Record<string, unknown>>;
  /** Adds `available`: what the place the choice was last looked for offered. */
  readonly listOffered?: boolean;
}

interface Picked {
  readonly element: HTMLElement;
  readonly label: string;
}

export interface FlowSettings {
  /** Whether any choice so far clicked something. */
  readonly changed: boolean;
  options(): HTMLElement[];
  /** What `menu` shows without choosing: its label, else a matching option's. */
  current(match: OptionMatch, menu: SettingsMenu): { element: HTMLElement | null; label: string };
  choose(choice: Choice, refusal: Refusal): Promise<Picked>;
  refuse(refusal: Refusal, offered?: string[]): Promise<never>;
  close(): Promise<void>;
}

const MENU_BUTTONS: Readonly<Record<SettingsMenu, { aria: string; shows: RegExp }>> = {
  model: {
    aria: 'button[aria-label*="选择模型"], button[aria-label*="model" i]',
    shows: /nano\s*banana|omni|veo/i,
  },
  aspectRatio: {
    aria: 'button[aria-label*="宽高比"], button[aria-label*="aspect" i]',
    shows: /\d+:\d+/,
  },
};

function findSurface(): HTMLElement | null {
  const selectors = [
    '.cdk-overlay-container [role="menu"]',
    '.cdk-overlay-container [role="dialog"]',
    '.cdk-overlay-container .cdk-overlay-pane',
    '[role="menu"]',
    '[role="dialog"]',
    '[role="listbox"]',
    '.flow-settings-popover',
  ];
  for (const selector of selectors) {
    for (const el of queryAll<HTMLElement>(document, selector)) {
      if (isVisuallyVisible(el) && !isVoyagerUiElement(el)) return el;
    }
  }
  return null;
}

function surfaceOptions(surface: HTMLElement): HTMLElement[] {
  return queryAll<HTMLElement>(
    surface,
    '[role="menuitemradio"], [role="menuitem"], [role="option"], [role="radio"], [role="tab"], button',
  ).filter((el) => isVisuallyVisible(el) && !isVoyagerUiElement(el));
}

function isDropdownTrigger(el: HTMLElement): boolean {
  if (el.hasAttribute('aria-haspopup') || el.hasAttribute('aria-expanded')) return true;
  const raw = normalizeForCompare(el.textContent ?? '').toLowerCase();
  if (raw.includes('arrow_drop_down') || raw.includes('expand_more')) return true;
  const role = el.getAttribute('role');
  if (role === 'menuitemradio' || role === 'radio' || role === 'option' || role === 'tab') {
    return false;
  }
  const aria = (el.getAttribute('aria-label') ?? '').toLowerCase();
  return /选择模型|model|宽高比|aspect/.test(aria);
}

export function isOptionSelected(el: HTMLElement): boolean {
  return (
    el.getAttribute('aria-checked') === 'true' ||
    el.getAttribute('aria-selected') === 'true' ||
    el.getAttribute('aria-pressed') === 'true' ||
    el.classList.contains('selected') ||
    el.classList.contains('is-selected') ||
    el.classList.contains('active')
  );
}

function findOption(surface: HTMLElement, match: OptionMatch): HTMLElement | null {
  return (
    surfaceOptions(surface).find(
      (el) => !isDropdownTrigger(el) && match(visibleOptionText(el), el),
    ) ?? null
  );
}

function findMenuButton(surface: HTMLElement, menu: SettingsMenu): HTMLElement | null {
  const { aria, shows } = MENU_BUTTONS[menu];
  const byAria = queryAll<HTMLElement>(surface, aria).find(
    (el) => isVisuallyVisible(el) && !isVoyagerUiElement(el),
  );
  if (byAria) return byAria;
  // The model family button is a plain button; the ratio one carries a dropdown arrow.
  const looksLike =
    menu === 'model'
      ? (el: HTMLElement) => el.tagName.toLowerCase() === 'button'
      : isDropdownTrigger;
  return (
    surfaceOptions(surface).find((el) => looksLike(el) && shows.test(visibleOptionText(el))) ?? null
  );
}

function overlayScope(): ParentNode {
  return document.querySelector('.cdk-overlay-container') ?? document;
}

/** Items of a menu opened from the popover (the model family list). */
function nestedMenuLabels(surface: HTMLElement): string[] {
  return queryAll<HTMLElement>(
    overlayScope(),
    '[role="menuitem"], [role="menuitemradio"], [role="option"]',
  )
    .filter((el) => !surface.contains(el) && isVisuallyVisible(el))
    .map(visibleOptionText)
    .filter(Boolean);
}

class Popover implements FlowSettings {
  changed = false;

  constructor(
    private readonly ctx: Ctx,
    private readonly trigger: HTMLButtonElement,
    private readonly surface: HTMLElement,
  ) {}

  options(): HTMLElement[] {
    return surfaceOptions(this.surface);
  }

  current(match: OptionMatch, menu: SettingsMenu) {
    const element = findOption(this.surface, match);
    const button = findMenuButton(this.surface, menu);
    const label =
      (button ? visibleOptionText(button) : '') || (element ? visibleOptionText(element) : '');
    return { element, label };
  }

  async choose(choice: Choice, refusal: Refusal): Promise<Picked> {
    if (choice.kind === 'element') {
      return choice.element ? this.click(choice.element) : this.refuse(refusal);
    }
    const direct = findOption(this.surface, choice.match);
    if (direct) return this.click(direct);
    switch (choice.kind) {
      case 'option':
        return this.refuse(refusal);
      case 'length': {
        const slid = await slideLength(this.ctx, this.surface, choice.seconds);
        if (!slid.ok) return this.refuse(refusal, slid.range ? [slid.range] : undefined);
        this.changed = true;
        return { element: slid.slider, label: `${choice.seconds}s` };
      }
      case 'menu': {
        const button = findMenuButton(this.surface, choice.menu);
        if (!button) return this.refuse(refusal, this.options().map(visibleOptionText));
        const shown = visibleOptionText(button);
        if (choice.match(shown, button)) return { element: button, label: shown };
        const nested = await this.chooseNested(button, choice.match);
        if (!nested) return this.refuse(refusal, nestedMenuLabels(this.surface));
        this.changed = true;
        return { element: nested, label: visibleOptionText(nested) || visibleOptionText(button) };
      }
      default: {
        const _exhaustive: never = choice;
        return _exhaustive;
      }
    }
  }

  async refuse(refusal: Refusal, offered?: string[]): Promise<never> {
    const details =
      refusal.listOffered && offered ? { ...refusal.details, available: offered } : refusal.details;
    await this.close();
    return this.ctx.fail(refusal.code, refusal.message, details);
  }

  async close(): Promise<void> {
    if (!findSurface()) return;
    pressEscape(document);
    const closed = await this.ctx.waitFor(() => (findSurface() ? null : true), {
      timeoutMs: budgetRemaining(this.ctx, 1_500),
    });
    if (!closed && isRendered(this.trigger)) {
      this.ctx.click(this.trigger);
      await this.ctx.waitFor(() => (findSurface() ? null : true), {
        timeoutMs: budgetRemaining(this.ctx, 1_500),
      });
    }
  }

  private click(option: HTMLElement): Picked {
    if (!isOptionSelected(option)) {
      this.ctx.click(option);
      this.changed = true;
    }
    return { element: option, label: visibleOptionText(option) };
  }

  /** Opens `button`'s menu and picks the match, preferring items outside the popover. */
  private async chooseNested(button: HTMLElement, match: OptionMatch): Promise<HTMLElement | null> {
    const { ctx, surface } = this;
    ctx.click(button);
    const scope = overlayScope();
    const findNested = (): HTMLElement | null => {
      const candidates = queryAll<HTMLElement>(
        scope,
        '[role="menuitemradio"], [role="menuitem"], [role="option"], [role="radio"], button',
      ).filter(
        (el) =>
          isVisuallyVisible(el) &&
          !isVoyagerUiElement(el) &&
          el !== button &&
          !isDropdownTrigger(el),
      );
      const outside = candidates.filter((el) => !surface.contains(el));
      return (
        outside.find((el) => match(visibleOptionText(el), el)) ??
        candidates.find((el) => match(visibleOptionText(el), el)) ??
        null
      );
    };
    const nested = await ctx.waitFor(findNested, {
      timeoutMs: budgetRemaining(ctx, MENU_TIMEOUT_MS),
    });
    if (!nested) return null;
    if (!isOptionSelected(nested)) {
      ctx.click(nested);
      await ctx.waitFor(
        () => (!isVisuallyVisible(nested) || isOptionSelected(nested) ? true : null),
        { timeoutMs: budgetRemaining(ctx, MENU_TIMEOUT_MS) },
      );
    }
    return nested;
  }
}

/** The popover, opened from `trigger` unless it already is. */
export async function openFlowSettings(
  ctx: Ctx,
  trigger: HTMLButtonElement,
): Promise<FlowSettings> {
  const existing = findSurface();
  if (existing) return new Popover(ctx, trigger, existing);
  ctx.click(trigger);
  const opened = await ctx.waitFor(findSurface, {
    timeoutMs: budgetRemaining(ctx, MENU_TIMEOUT_MS),
  });
  if (!opened) return ctx.fail('menu-not-found', 'Google Flow settings popover did not open.');
  return new Popover(ctx, trigger, opened);
}
