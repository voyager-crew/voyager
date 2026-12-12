/**
 * The last automatic pick of the model and of the thinking level, as closed
 * words for the site check (#1113). Never a label, name or id: the report is
 * pasted into public issues.
 */

export type PickKind = 'model' | 'thinking';
export type PickOutcome = 'switched' | 'unchanged' | 'failed' | 'cancelled' | 'skipped';
export type PickReason =
  | 'clicked'
  | 'already-selected'
  | 'pill-matches'
  | 'busy'
  | 'yielded'
  | 'retired'
  | 'no-trigger'
  | 'no-menu'
  | 'no-row'
  | 'no-thinking-row'
  | 'no-submenu'
  | 'no-levels'
  | 'no-match'
  | 'error';

export interface PickRecord {
  readonly result: PickOutcome;
  readonly reason: PickReason;
  /** The menu the pick worked in. */
  readonly ui: 'react' | 'angular';
}

const outcomes = new Map<PickKind, PickRecord>();

export function recordPickOutcome(kind: PickKind, record: PickRecord): void {
  outcomes.set(kind, record);
}

export function readPickOutcome(kind: PickKind): PickRecord | null {
  return outcomes.get(kind) ?? null;
}

export function clearPickOutcomes(): void {
  outcomes.clear();
}
