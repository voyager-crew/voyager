/** Saved highlights as the packaged builtin plugin `voyager.chatgpt-highlight` runs it. */
import type { PluginScope } from '@/features/plugins/runtime/pluginScope';

import { chatGptSelectionPage } from '../selectionToolbar/chatgptPage';
import { startSelectionToolbarHost } from '../selectionToolbar/host';
import { chatGptHighlightPage } from './chatgptPage';
import { startHighlightAction } from './highlightAction';
import { runHighlight } from './pluginHandler';

/** ChatGPT has no permanent toolbar, so the plugin also owns the toolbar its action appears in. */
export function activateChatGptHighlight(scope: PluginScope): void {
  runHighlight(
    scope,
    () => {
      const stopToolbar = startSelectionToolbarHost(chatGptSelectionPage);
      const stopAction = startHighlightAction(undefined, chatGptHighlightPage);
      return () => {
        stopAction();
        stopToolbar();
      };
    },
    'chatgpt-highlight',
  );
}
