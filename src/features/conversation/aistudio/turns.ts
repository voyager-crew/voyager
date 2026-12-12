import { renderedCheck, isVoyagerUiElement, queryAll } from '@/core/utils/renderedElements';

export type AiStudioTurnRole = 'user' | 'model';

export interface AiStudioTurn {
  readonly element: HTMLElement;
  readonly key: string;
  readonly role: AiStudioTurnRole;
}

function roleOf(turn: HTMLElement): AiStudioTurnRole | null {
  const role = turn.querySelector('[data-turn-role]')?.getAttribute('data-turn-role') ?? '';
  if (/^user$/i.test(role)) return 'user';
  if (/^model$/i.test(role)) return 'model';
  return null;
}

export function readAiStudioTurns(doc: Document = document): AiStudioTurn[] {
  const rendered = renderedCheck();
  const turns: AiStudioTurn[] = [];
  for (const element of queryAll<HTMLElement>(doc, 'ms-chat-turn')) {
    if (!rendered(element) || isVoyagerUiElement(element)) continue;
    const role = roleOf(element);
    if (!role) continue;
    turns.push({ element, role, key: element.id || `ms-turn-${turns.length}` });
  }
  return turns;
}

export function isThoughtTurn(turn: Pick<AiStudioTurn, 'element'>): boolean {
  return (
    turn.element.classList.contains('thought-activity-host') ||
    (turn.element.querySelector('ms-agent-activity-steps') !== null &&
      turn.element.querySelector('ms-text-chunk, ms-image-chunk, ms-video-generation-gallery') ===
        null)
  );
}
