import type { PluginScope } from '@/features/plugins/runtime/pluginScope';
import type { PluginSettings, SiteAdapter } from '@/features/plugins/types';
import { openAIStudioFolderSession } from '@/pages/content/folder/session/aistudioFolderSessions';

import { startNewChatFiling } from '../newChatFiling';
import { startSessionFolders } from '../sessionFolders';
import type { FolderRuntime } from '../types';
import { aistudioNewChatPort } from './newChat';
import { AIStudioFoldersView, aistudioPageDom } from './view';

export function startFolders(
  scope: PluginScope,
  settings: PluginSettings,
  adapter: SiteAdapter,
): FolderRuntime | null {
  const dom = adapter.folders && aistudioPageDom(adapter.folders);
  if (!dom) return null;
  const lease = openAIStudioFolderSession();
  return startSessionFolders<AIStudioFoldersView>(
    scope,
    settings,
    lease,
    (hideArchived, current) => {
      const port = aistudioNewChatPort(lease.session, adapter.selectors, current);
      const newChat = port && startNewChatFiling(scope, port);
      return new AIStudioFoldersView(lease.session, dom, hideArchived, newChat?.menuItems);
    },
  );
}
