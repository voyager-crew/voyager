import { afterEach, expect, it, vi } from 'vitest';

import { acceptsGeminiTurnCollection } from '../turnIntegrity';

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

function renamedTurns(count: number) {
  const root = document.body;
  root.innerHTML = `<div class="conversation-container">
    <new-question>Q</new-question><new-answer>A</new-answer>
  </div>`.repeat(count);
  const users = Array.from(root.querySelectorAll<HTMLElement>('new-question'));
  const assistants = Array.from(root.querySelectorAll<HTMLElement>('new-answer'));
  return { root, users, assistants };
}

it('proves a repaired transcript with a linear number of document comparisons', () => {
  const turns = renamedTurns(100);
  const positions = vi.spyOn(Node.prototype, 'compareDocumentPosition');
  expect(acceptsGeminiTurnCollection(turns, { root: turns.root, users: [], assistants: [] })).toBe(
    true,
  );
  // Include jsdom's own ordering pass over the exchange containers.
  expect(positions.mock.calls.length).toBeLessThanOrEqual(5 * turns.users.length);
});

it('rejects reversed, orphaned or missing replies, including an unclaimed last answer', () => {
  const turns = renamedTurns(3);
  const [first, second, last] = turns.assistants;
  const accepts = (assistants: HTMLElement[]) =>
    acceptsGeminiTurnCollection(
      { ...turns, assistants },
      { root: turns.root, users: [], assistants: [] },
    );
  expect(accepts([second, first, last])).toBe(false);
  expect(accepts([first, last])).toBe(false);
  expect(accepts([first, second])).toBe(false);
  turns.root.append(last);
  expect(accepts([first, second, last])).toBe(false);
  last.remove();
  expect(accepts([first, second])).toBe(true);
});

it('accepts a final empty reply only when the bundle proves that exact host', () => {
  const turns = renamedTurns(2);
  const last = turns.assistants[1];
  last.replaceChildren();
  const bundled = { ...turns, users: [] };
  expect(acceptsGeminiTurnCollection(turns, { ...bundled, assistants: [] })).toBe(false);
  expect(acceptsGeminiTurnCollection(turns, bundled)).toBe(true);
  turns.users[1].before(last);
  expect(acceptsGeminiTurnCollection(turns, bundled)).toBe(false);
});
