import type { PluginScope } from '@/features/plugins/runtime/pluginScope';
import type { PluginSettings } from '@/features/plugins/types';
import { openGeminiFolderSession } from '@/pages/content/folder/session/geminiFolderSessions';

import { startSessionFolders } from '../sessionFolders';
import type { FolderRuntime } from '../types';
import { GeminiFoldersView } from './view';

export function startFolders(scope: PluginScope, settings: PluginSettings): FolderRuntime {
  const lease = openGeminiFolderSession();
  return startSessionFolders(
    scope,
    settings,
    lease,
    (hideArchived) => new GeminiFoldersView(lease.session, hideArchived),
  );
}
