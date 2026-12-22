import { GEMINI_REACT_EXCHANGE_OWNER } from '@/core/gemini/turnOwners';
import { createReactTurnReader } from '@/core/gemini/turnPairs';
import { hashString } from '@/core/utils/hash';

import { isServerTurnId, makeStableTurnId, readServerTurnId } from '../fork/turnId';

/**
 * Ids given to React turns whose reply had no response id yet. A selection holds ids, so such a
 * turn keeps its first one when the reply gets its response id while the user is selecting.
 */
const pendingTurnIds = new WeakMap<HTMLElement, string>();

function readOrCreateTurnId(
  element: HTMLElement,
  index: number,
  readReplies: ReturnType<typeof createReactTurnReader>,
): string {
  const pendingId = pendingTurnIds.get(element);
  if (pendingId) return pendingId;
  const serverId = readServerTurnId(element, readReplies);
  if (serverId) return serverId;
  const cached = element.dataset.turnId?.trim();
  if (!cached) return makeStableTurnId(index);
  // A server id left on a React node by an earlier read may belong to another turn.
  const stale = isServerTurnId(cached) && element.closest(GEMINI_REACT_EXCHANGE_OWNER) !== null;
  return stale ? makeStableTurnId(index) : cached;
}

function normalizeTurnText(element: HTMLElement, index: number): string {
  return (
    String(element.textContent || '')
      .replace(/\s+/g, ' ')
      .trim() || `user-${index}`
  );
}

function ownsActiveExportSelector(element: HTMLElement, turnId: string): boolean {
  return Array.from(element.querySelectorAll<HTMLElement>('.gv-export-msg-selector')).some(
    (selector) => selector.dataset.gvExportMessageId === `${turnId}:u`,
  );
}

/**
 * Resolves a unique export id for every user turn without trusting Gemini's
 * data-turn-id values to be unique. Lazy-loaded history can be numbered in
 * separate batches, producing repeated ids such as u-0 ... u-9.
 *
 * When selection mode is already active, the element that owns the existing
 * checkbox keeps the colliding id so its selection state does not jump to an
 * older message after history is prepended.
 */
export function resolveUniqueExportTurnIds(elements: HTMLElement[]): string[] {
  const ownersById = new Map<string, HTMLElement[]>();
  const readReplies = createReactTurnReader();

  elements.forEach((element, index) => {
    const id = readOrCreateTurnId(element, index, readReplies);
    if (!id) return;
    const owners = ownersById.get(id) ?? [];
    owners.push(element);
    ownersById.set(id, owners);
  });

  const preferredOwnerById = new Map<string, HTMLElement>();
  ownersById.forEach((owners, id) => {
    const activeOwner = owners.find((owner) => ownsActiveExportSelector(owner, id));
    const pendingOwner = owners.find((owner) => pendingTurnIds.get(owner) === id);
    preferredOwnerById.set(id, activeOwner ?? pendingOwner ?? owners[0]);
  });

  const reservedExistingIds = new Set(preferredOwnerById.keys());
  const usedIds = new Set<string>();

  const ids = elements.map((element, index) => {
    const existingId = readOrCreateTurnId(element, index, readReplies);
    if (existingId && preferredOwnerById.get(existingId) === element && !usedIds.has(existingId)) {
      usedIds.add(existingId);
      return existingId;
    }

    const base = `u-${hashString(normalizeTurnText(element, index))}`;
    let candidate = base;
    let suffix = 1;
    while (usedIds.has(candidate) || reservedExistingIds.has(candidate)) {
      suffix += 1;
      candidate = `${base}~${suffix}`;
    }

    usedIds.add(candidate);
    return candidate;
  });
  elements.forEach((element, index) => {
    if (isServerTurnId(ids[index]) || !element.closest(GEMINI_REACT_EXCHANGE_OWNER)) return;
    pendingTurnIds.set(element, ids[index]);
  });
  return ids;
}
