import type { PluginScope } from '@/features/plugins/runtime/pluginScope';
import type { PluginSettings } from '@/features/plugins/types';

import { HIDE_FILED_SETTING } from './hideFiled';
import type { FolderRuntime } from './types';

interface SessionView {
  readonly onScreen: boolean;
  setHideArchived(enabled: boolean): void;
  start(): Promise<void>;
  destroy(): void;
}

/** Native pages share a folder session with the content script. Release it after the view. */
export function startSessionFolders<View extends SessionView>(
  scope: PluginScope,
  settings: PluginSettings,
  lease: { ready: Promise<void>; release(): Promise<void> },
  createView: (hideArchived: boolean, current: () => View | null) => View,
): FolderRuntime {
  let view: View | null = null;
  let hideArchived = settings[HIDE_FILED_SETTING] === true;
  scope.effect(() => () => lease.release(), 'folders:session');
  scope.effect(async () => {
    await lease.ready;
    if (scope.isDisposed) return () => {};
    const shown = createView(hideArchived, () => view);
    view = shown;
    // A view may need destroy() to finish an in-flight start().
    scope.effect(
      () => () => {
        view = null;
        shown.destroy();
      },
      'folders:view',
    );
    await shown.start();
    return () => {};
  }, 'folders:start');

  return {
    onScreen: () => (view?.onScreen ? 1 : 0),
    updateSettings(next) {
      hideArchived = next[HIDE_FILED_SETTING] === true;
      view?.setHideArchived(hideArchived);
    },
  };
}
