import { getGeminiTurnView, type GeminiTurnView } from './selectors';
import { getGeminiTurnSelectors } from './turnSelectors';

export interface GeminiPromptPreferences {
  readonly override: string;
  readonly auto: string;
}

/** These preferences belong to the page origin. A malformed old selector must not break a read. */
export function readGeminiPromptPreferences(doc: Document = document): GeminiPromptPreferences {
  const read = (key: string) => {
    try {
      const selector = doc.defaultView?.localStorage.getItem(key);
      if (!selector) return '';
      doc.querySelector(selector);
      return selector;
    } catch {
      return '';
    }
  };
  return {
    override: read('geminiTimelineUserTurnSelector'),
    auto: read('geminiTimelineUserTurnSelectorAuto'),
  };
}

/** Online profiles never pick up stale auto-detected nodes, even during a bundled retry.
 * A live observer tries its cached selector last. A collection preserves configured priority. */
export function geminiUserTurnSelectors(
  view: GeminiTurnView = getGeminiTurnView(),
  preferences = readGeminiPromptPreferences(),
  mode: 'collection' | 'observer' = 'collection',
): string[] {
  const defaults = getGeminiTurnSelectors('turn.user', view);
  const auto = getGeminiTurnView().remoteKeys.has('turn.user') ? '' : preferences.auto;
  if (mode === 'observer' && !preferences.override)
    return auto && !defaults.includes(auto) ? [...defaults, auto] : defaults;
  const first = preferences.override || auto;
  return first ? [first, ...defaults.filter((selector) => selector !== first)] : defaults;
}

export function geminiAssistantTurnSelectors(view: GeminiTurnView = getGeminiTurnView()): string[] {
  return [
    ...getGeminiTurnSelectors('turn.assistant', view),
    ...getGeminiTurnSelectors('turn.assistantFallback', view),
  ];
}
