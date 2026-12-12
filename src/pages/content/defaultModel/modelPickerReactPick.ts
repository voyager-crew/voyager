/**
 * Picks the stored thinking level on Gemini's React model menu (#1113,
 * UNVERIFIED: the submenu has never been seen). The model menu is already
 * open; this opens the thinking submenu by keyboard (a click if ArrowRight did
 * nothing), clicks the matching level and closes both menus with Escape. Any
 * doubt (no submenu, no levels, no exact match) closes the menus untouched and
 * ends the session quietly: an unverified path must not raise the
 * "couldn't auto-apply" warning.
 */
import type { PickOutcome, PickReason } from './autoApplyOutcome';
import type { PickerInteraction, ThinkingPickResult } from './modelPicker';
import { openReactThinkingSubmenu, resolveReactThinkingIndex } from './modelPickerReactThinking';
import type { DefaultModelPreferences, DefaultThinkingLevel } from './preferences';

const POLL_MS = 50;
/** How long ArrowRight gets before the row is clicked instead. */
const KEYBOARD_WAIT_MS = 500;
const CLICK_WAIT_MS = 1000;

export type ReactLevels = {
  pane: HTMLElement;
  items: HTMLElement[];
  labels: string[];
  selected: boolean[];
};

export type ReactPick = {
  result: ThinkingPickResult;
  outcome: PickOutcome;
  reason: PickReason;
};

const pause = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));

async function waitForLevels(
  read: () => ReactLevels | null,
  isCurrent: () => boolean,
  ms: number,
): Promise<ReactLevels | null> {
  const startedAt = Date.now();
  while (isCurrent() && Date.now() - startedAt < ms) {
    const levels = read();
    if (levels?.pane.isConnected && levels.items.length) return levels;
    await pause(POLL_MS);
  }
  return null;
}

export async function pickReactThinking(options: {
  row: HTMLElement;
  target: DefaultThinkingLevel;
  interaction: PickerInteraction;
  preferences: DefaultModelPreferences;
  read: () => ReactLevels | null;
  close: () => void;
}): Promise<ReactPick> {
  const { row, target, interaction, preferences, read, close } = options;
  const quit = (reason: PickReason): ReactPick => {
    close();
    interaction.stop();
    return { result: 'unchanged', outcome: 'failed', reason };
  };

  openReactThinkingSubmenu(row);
  let levels = await waitForLevels(read, interaction.isCurrent, KEYBOARD_WAIT_MS);
  if (!levels && interaction.isCurrent() && row.isConnected) {
    if (row.getAttribute('aria-expanded') !== 'true') row.click();
    levels = await waitForLevels(read, interaction.isCurrent, CLICK_WAIT_MS);
  }
  if (!interaction.isCurrent())
    return { result: 'cancelled', outcome: 'cancelled', reason: 'retired' };
  // Reread: the submenu may have repainted while the wait resumed.
  levels = levels ? read() : null;
  if (!levels?.pane.isConnected) return quit('no-submenu');
  if (!levels.items.length) return quit('no-levels');

  const index = resolveReactThinkingIndex(levels.labels, target, (at, count) =>
    preferences.thinkingModeForRow(at, count),
  );
  const item = levels.items[index];
  if (!item || !levels.pane.contains(item)) return quit('no-match');

  interaction.resetFailures();
  if (levels.selected[index]) {
    close();
    interaction.stop();
    return { result: 'unchanged', outcome: 'unchanged', reason: 'already-selected' };
  }
  item.click();
  close();
  interaction.focusInput();
  return { result: 'switched', outcome: 'switched', reason: 'clicked' };
}
