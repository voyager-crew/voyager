// Model-menu locking adapts interaction ideas from Gemini Helper by urzeye
// (https://greasyfork.org/scripts/558318-gemini-helper, https://github.com/urzeye/tampermonkey-scripts).
import {
  getBundledGeminiSelectorView,
  getGeminiSelectorView,
  type GeminiSelectorView,
} from '@/core/gemini/selectors';
import { logger } from '@/core/services/LoggerService';

import {
  type PickKind,
  type PickOutcome,
  type PickReason,
  recordPickOutcome,
} from './autoApplyOutcome';
import { ModelPickerDom } from './modelPickerDom';
import { isInlineThinkingItem } from './modelPickerMetadata';
import {
  readModelChoice,
  readModelPicker,
  readModelTrigger,
  readNestedThinkingChoice,
  readThinkingChoice,
} from './modelPickerOperations';
import { isReactPickerTrigger, readReactItemLabel } from './modelPickerReact';
import { pickReactThinking } from './modelPickerReactPick';
import { closeReactMenus, reactThinkingItems } from './modelPickerReactThinking';
import { pickerSelector, readPickerPill } from './modelPickerSelectors';
import { DefaultModelPreferences } from './preferences';
import type { DefaultModelSetting, DefaultThinkingLevel } from './preferences';

// Retry policy and composer focus belong to the automatic-application state machine.
export type PickerInteraction = {
  /** Retired sessions may not click, persist, focus or close a menu after an await. */
  isCurrent: () => boolean;
  shouldYield: () => boolean;
  stop: () => void;
  failed: () => void;
  resetFailures: () => void;
  focusInput: () => void;
};

const MENU_POLL_INTERVAL_MS = 50;
export type ThinkingPickResult = 'switched' | 'unchanged' | 'cancelled';

/** A React thinking submenu and the opener row that had it open when its stars went in. */
export type ReactThinkingTarget = { pane: HTMLElement; opener: HTMLElement };

function pause(ms: number): Promise<void> {
  return new Promise<void>((resolve) => window.setTimeout(resolve, ms));
}

type ModelChoice = ReturnType<typeof readModelChoice>['value'];
type ThinkingChoice = ReturnType<typeof readThinkingChoice>['value'];
type NestedThinkingChoice = ReturnType<typeof readNestedThinkingChoice>['value'];

export class ModelPicker {
  private isLocked = false;

  public constructor(private readonly preferences: DefaultModelPreferences) {}

  private readView(): GeminiSelectorView {
    return getGeminiSelectorView();
  }

  /** Notes the pick's outcome for the site check, then returns `result`. */
  private noted<T extends string>(
    kind: PickKind,
    trigger: HTMLElement | null,
    result: T,
    outcome: PickOutcome,
    reason: PickReason,
  ): T {
    recordPickOutcome(kind, {
      result: outcome,
      reason,
      ui: isReactPickerTrigger(trigger) ? 'react' : 'angular',
    });
    return result;
  }

  public async selectModel(
    targetModel: DefaultModelSetting,
    interaction: PickerInteraction,
  ): Promise<'switched' | 'already-selected' | 'failed' | 'cancelled'> {
    const note = <T extends string>(
      trigger: HTMLElement | null,
      result: T,
      outcome: PickOutcome,
      reason: PickReason,
    ) => this.noted('model', trigger, result, outcome, reason);
    if (!interaction.isCurrent()) return note(null, 'cancelled', 'cancelled', 'retired');
    const opening = this.readTrigger();
    const trigger = opening.value.button;
    if (!trigger || !opening.value.lines.length) {
      return note(trigger, 'failed', 'failed', 'no-trigger');
    }
    if (this.preferences.modelMatchesLines(targetModel, opening.value.lines)) {
      interaction.stop();
      return note(trigger, 'already-selected', 'unchanged', 'pill-matches');
    }
    if (interaction.shouldYield()) {
      interaction.stop();
      return note(trigger, 'failed', 'skipped', 'yielded');
    }
    if (this.isLocked) return note(trigger, 'failed', 'skipped', 'busy');
    this.isLocked = true;
    try {
      trigger.click();
      const accepted = await this.waitForModelChoice(
        opening.view,
        trigger,
        targetModel,
        interaction.isCurrent,
      );
      if (!interaction.isCurrent()) return note(trigger, 'cancelled', 'cancelled', 'retired');
      // The menu may repaint selected state while the await resumes; reread before acting.
      const choice = accepted ? readModelChoice(accepted.view, trigger, targetModel).value : null;
      if (
        !choice?.item ||
        !choice.description ||
        !choice.panel.isConnected ||
        !choice.panel.contains(choice.item)
      ) {
        this.closeMenu(trigger);
        interaction.failed();
        return note(trigger, 'failed', 'failed', accepted ? 'no-row' : 'no-menu');
      }
      if (!choice.selected) {
        choice.item.click();
        interaction.focusInput();
        return note(trigger, 'switched', 'switched', 'clicked');
      }
      this.closeMenu(trigger);
      interaction.stop();
      await this.preferences.rememberTriggerPillLabel(targetModel, {
        name: choice.description.name,
        id: choice.description.id,
        pill: readPickerPill(trigger)[0],
      });
      if (!interaction.isCurrent()) return note(trigger, 'cancelled', 'cancelled', 'retired');
      return note(trigger, 'already-selected', 'unchanged', 'already-selected');
    } catch (error) {
      logger.warn('Auto model lock failed', { error: String(error) });
      return note(trigger, 'failed', 'failed', 'error');
    } finally {
      this.isLocked = false;
    }
  }

  public async selectThinking(
    target: DefaultThinkingLevel,
    interaction: PickerInteraction,
  ): Promise<ThinkingPickResult> {
    let trigger: HTMLElement | null = null;
    const note = (result: ThinkingPickResult, outcome: PickOutcome, reason: PickReason) =>
      this.noted('thinking', trigger, result, outcome, reason);
    if (!interaction.isCurrent()) return note('cancelled', 'cancelled', 'retired');
    if (interaction.shouldYield()) {
      interaction.stop();
      return note('unchanged', 'skipped', 'yielded');
    }
    if (this.isLocked) return note('unchanged', 'skipped', 'busy');
    this.isLocked = true;
    try {
      const opening = this.readTrigger();
      trigger = opening.value.button;
      if (!trigger) return note('unchanged', 'failed', 'no-trigger');
      const opened = trigger;
      opened.click();
      const accepted = await this.waitForThinkingChoice(
        opening.view,
        opened,
        interaction.isCurrent,
      );
      if (!interaction.isCurrent()) return note('cancelled', 'cancelled', 'retired');
      const choice = accepted ? readThinkingChoice(accepted.view, opened).value : null;
      if (!choice?.panel.isConnected) {
        this.closeMenu(opened);
        interaction.failed();
        return note('unchanged', 'failed', 'no-menu');
      }
      if (choice.items.length) {
        const index =
          choice.items.length === 1
            ? 0
            : this.preferences.resolveThinkingRowIndex(choice.labels, target);
        const item = choice.items[index];
        if (!item || !choice.panel.contains(item)) {
          this.closeMenu(opened);
          interaction.failed();
          return note('unchanged', 'failed', 'no-match');
        }
        const result = this.applyThinkingItem(opened, item, choice.selected[index], interaction);
        return note(result, result, result === 'switched' ? 'clicked' : 'already-selected');
      }
      const row = choice.row;
      if (!row) {
        this.closeMenu(opened);
        interaction.stop();
        return note('unchanged', 'failed', 'no-thinking-row');
      }
      if (!row.isConnected) {
        this.closeMenu(opened);
        return note('unchanged', 'failed', 'no-thinking-row');
      }
      if (choice.react) {
        const view = choice.view;
        const pick = await pickReactThinking({
          row,
          target,
          interaction,
          preferences: this.preferences,
          read: () => readNestedThinkingChoice(view, opened, row).value,
          close: () => this.closeMenu(opened),
        });
        return note(pick.result, pick.outcome, pick.reason);
      }
      this.openThinkingLevelSubmenu(row, choice.content);
      const acceptedNested = await this.waitForNestedThinkingChoice(
        choice.view,
        opened,
        row,
        interaction.isCurrent,
      );
      if (!interaction.isCurrent()) return note('cancelled', 'cancelled', 'retired');
      const nested = acceptedNested
        ? readNestedThinkingChoice(acceptedNested.view, opened, row).value
        : null;
      if (!nested?.pane.isConnected) {
        this.closeMenu(opened);
        interaction.failed();
        return note('unchanged', 'failed', 'no-submenu');
      }
      // A submenu that mounted without levels is not a failed open.
      if (!nested.items.length) {
        this.closeMenu(opened);
        return note('unchanged', 'failed', 'no-levels');
      }
      const index = this.preferences.resolveThinkingRowIndex(nested.labels, target);
      const item = nested.items[index];
      if (!item || !nested.pane.contains(item)) {
        this.closeMenu(opened);
        interaction.failed();
        return note('unchanged', 'failed', 'no-match');
      }
      const result = this.applyThinkingItem(opened, item, nested.selected[index], interaction);
      return note(result, result, result === 'switched' ? 'clicked' : 'already-selected');
    } catch (error) {
      logger.warn('Auto thinking-level lock failed', { error: String(error) });
      return note('unchanged', 'failed', 'error');
    } finally {
      this.isLocked = false;
    }
  }

  private applyThinkingItem(
    trigger: HTMLElement,
    item: HTMLElement,
    selected: boolean,
    interaction: PickerInteraction,
  ): 'switched' | 'unchanged' {
    if (!selected) {
      item.click();
      this.closeMenu(trigger);
      interaction.focusInput();
      interaction.resetFailures();
      return 'switched';
    }
    this.closeMenu(trigger);
    interaction.resetFailures();
    interaction.stop();
    return 'unchanged';
  }

  private async waitForModelChoice(
    view: GeminiSelectorView,
    trigger: HTMLElement,
    target: DefaultModelSetting,
    isCurrent: () => boolean,
  ): Promise<ModelChoice> {
    const startedAt = Date.now();
    while (isCurrent() && Date.now() - startedAt < 1500) {
      const choice = readModelChoice(view, trigger, target).value;
      if (choice?.panel.isConnected) return choice;
      await pause(MENU_POLL_INTERVAL_MS);
    }
    return null;
  }

  private async waitForThinkingChoice(
    view: GeminiSelectorView,
    trigger: HTMLElement,
    isCurrent: () => boolean,
  ): Promise<ThinkingChoice> {
    const startedAt = Date.now();
    while (isCurrent() && Date.now() - startedAt < 1500) {
      const choice = readThinkingChoice(view, trigger).value;
      if (choice?.panel.isConnected) return choice;
      await pause(MENU_POLL_INTERVAL_MS);
    }
    return null;
  }

  private async waitForNestedThinkingChoice(
    view: GeminiSelectorView,
    trigger: HTMLElement,
    row: HTMLElement,
    isCurrent: () => boolean,
  ): Promise<NestedThinkingChoice> {
    const startedAt = Date.now();
    while (isCurrent() && Date.now() - startedAt < 1500) {
      const choice = readNestedThinkingChoice(view, trigger, row).value;
      if (choice?.pane.isConnected && choice.items.length) return choice;
      await pause(MENU_POLL_INTERVAL_MS);
    }
    return null;
  }

  private openThinkingLevelSubmenu(thinkingRow: HTMLElement, content: HTMLElement | null): void {
    const targets = content && content !== thinkingRow ? [thinkingRow, content] : [thinkingRow];
    const mouseInit: MouseEventInit = { bubbles: true, cancelable: true };
    const enterInit: MouseEventInit = { bubbles: false, cancelable: true };
    for (const target of targets) {
      if ('PointerEvent' in window) {
        const pointerInit: PointerEventInit = {
          bubbles: true,
          cancelable: true,
          pointerType: 'mouse',
        };
        target.dispatchEvent(new PointerEvent('pointerover', pointerInit));
        target.dispatchEvent(new PointerEvent('pointerenter', { ...pointerInit, bubbles: false }));
        target.dispatchEvent(new PointerEvent('pointermove', pointerInit));
      }
      target.dispatchEvent(new MouseEvent('mouseover', mouseInit));
      target.dispatchEvent(new MouseEvent('mouseenter', enterInit));
      target.dispatchEvent(new MouseEvent('mousemove', mouseInit));
    }
    thinkingRow.focus({ preventScroll: true });
    thinkingRow.click();
  }

  /**
   * Close the picker's menu. Angular closes on the body click; the React
   * interface's menu ignores it, so it (and its open thinking submenu) also
   * gets Escape (a no-op off React).
   */
  private closeMenu(trigger: HTMLElement): void {
    document.body.click();
    closeReactMenus(
      trigger,
      pickerSelector(getBundledGeminiSelectorView(), 'modelPicker.container'),
    );
  }

  private readTrigger() {
    return readModelTrigger(this.readView());
  }

  public describeItem(item: HTMLElement, view?: GeminiSelectorView) {
    if (view) return new ModelPickerDom(view).describeItem(item);
    return readModelPicker(
      this.readView(),
      (dom) => dom.describeItem(item),
      (value) => Boolean(value.kind === 'model' ? value.name : value.thinkingLabel),
    ).value;
  }

  public describeMenu(panel: HTMLElement, view = this.readView()) {
    return readModelPicker(
      view,
      (dom) => dom.describeMenu(panel),
      (menu) => menu.kind !== 'other' && menu.items.length > 0,
    ).value;
  }

  public resolveAddedMenu(root: HTMLElement): HTMLElement | null {
    return readModelPicker(
      this.readView(),
      (dom) => {
        const panel = dom.resolveAddedMenu(root);
        if (panel && dom.remote) dom.describeMenu(panel);
        return panel;
      },
      (panel) => panel !== null,
    ).value;
  }

  /** Only the bundled React trigger and its own opener may claim portaled menus. */
  public openReactMenus(): HTMLElement[] {
    const dom = new ModelPickerDom(getBundledGeminiSelectorView());
    const menu = dom.findReactMenu();
    if (!menu) return [];
    const submenu = dom.findReactThinkingSubmenu();
    return submenu ? [menu, submenu] : [menu];
  }

  public getModeSwitchMenuPanel(): HTMLElement | null {
    return readModelPicker(
      this.readView(),
      (dom) => {
        const panel = dom.getModeSwitchMenuPanel();
        if (panel && dom.remote && dom.describeMenu(panel).kind !== 'model') return null;
        return panel;
      },
      (panel) => panel !== null,
    ).value;
  }

  public findThinkingLevelSubmenuPane(): HTMLElement | null {
    return readModelPicker(
      this.readView(),
      (dom) => {
        const pane = dom.findThinkingLevelSubmenuPane();
        if (pane && dom.remote) dom.describeMenu(pane);
        return pane;
      },
      (pane) => pane !== null,
    ).value;
  }

  public readTriggerPillLines(): string[] {
    return this.readTrigger().value.lines;
  }

  public thinkingItems(pane: HTMLElement, view: GeminiSelectorView): HTMLElement[] {
    return new ModelPickerDom(view).thinkingItems(pane);
  }

  public starAnchor(item: HTMLElement, kind: 'model' | 'thinking', view: GeminiSelectorView) {
    return new ModelPickerDom(view).starAnchor(item, kind);
  }

  /** The clicked star keeps the item it was attached to, never a newly matched ancestor. */
  public isCurrentModelStar(item: HTMLElement, id: string | null, name: string): boolean {
    return readModelPicker(
      this.readView(),
      (dom) => {
        // The star's own menu, not whichever menu the page lists first.
        const panel = dom.menuOf(item);
        if (!panel || !panel.isConnected) return false;
        const menu = dom.describeMenu(panel);
        const description = dom.describeItem(item);
        return (
          menu.kind === 'model' &&
          menu.items.includes(item) &&
          description.kind === 'model' &&
          description.id === id &&
          description.name === name
        );
      },
      Boolean,
    ).value;
  }

  /** `pane` with its opener when it is the thinking submenu the React picker has open now. */
  public reactThinkingTarget(pane: HTMLElement): ReactThinkingTarget | null {
    const dom = new ModelPickerDom(getBundledGeminiSelectorView());
    const opener = dom.findReactThinkingRow();
    return opener && dom.findReactThinkingSubmenu() === pane ? { pane, opener } : null;
  }

  /** The level rows of a React thinking submenu, read from the submenu alone. */
  public reactThinkingRows(pane: HTMLElement): HTMLElement[] {
    return pane.isConnected ? reactThinkingItems(pane) : [];
  }

  /**
   * The level a clicked star's row stands for now, read from the React
   * submenu the star went into (`react`, with its opener), or null when the
   * row no longer belongs there. Base UI can report the opener collapsed
   * between the press and the click (#1113), so `aria-expanded` is not read.
   * React also rewrites a row's text in place while keeping the row, so the
   * name is read at click time rather than compared with the one seen when
   * the star went in. The submenu must still hold the row and still be the
   * one the opener controls.
   */
  public readReactThinkingRow(
    item: HTMLElement,
    react: ReactThinkingTarget,
  ): { index: number; label: string; count: number } | null {
    const { pane } = react;
    // Gemini may swap the opener row for a new one; then ask the row it shows now.
    const opener = react.opener.isConnected
      ? react.opener
      : new ModelPickerDom(getBundledGeminiSelectorView()).findReactThinkingRow();
    if (
      !item.isConnected ||
      opener === null ||
      !opensReactPane({ pane, opener }) ||
      item.closest('[role="menu"]') !== pane
    ) {
      return null;
    }
    const rows = this.reactThinkingRows(pane);
    const index = rows.indexOf(item);
    return index === -1 ? null : { index, label: readReactItemLabel(item), count: rows.length };
  }

  public isCurrentThinkingStar(item: HTMLElement, index: number, label: string): boolean {
    return readModelPicker(
      this.readView(),
      (dom) => {
        let items: HTMLElement[];
        if (isInlineThinkingItem(item)) {
          const panel = dom.menuOf(item);
          if (!panel || !panel.isConnected) return false;
          dom.describeMenu(panel);
          items = dom.findInlineThinkingItems(panel);
        } else {
          const pane = dom.findThinkingLevelSubmenuPane();
          if (!pane || !pane.isConnected) return false;
          items = dom.getThinkingLevelItems();
        }
        return items[index] === item && dom.getThinkingLevelLabel(item) === label;
      },
      Boolean,
    ).value;
  }
}

/**
 * Whether the opener still names `pane` as its submenu. An opener without
 * `aria-controls` names nothing, so only the submenu checks apply; one that
 * now controls another submenu, or an id that no longer resolves, does not.
 */
function opensReactPane({ pane, opener }: ReactThinkingTarget): boolean {
  if (!opener.isConnected) return false;
  const id = opener.getAttribute('aria-controls');
  if (!id) return true;
  const controlled = document.getElementById(id);
  if (!controlled) return false;
  const menu = controlled.matches('[role="menu"]')
    ? controlled
    : (controlled.querySelector('[role="menu"]') ?? controlled.closest('[role="menu"]'));
  return menu === pane;
}
