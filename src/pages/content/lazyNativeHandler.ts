import type { NativeHandler } from '@/features/plugins/runtime/nativeHandlers';
import type { PluginSettings } from '@/features/plugins/types';

/** Import only a granted plugin. Its scope may be disabled or updated while the chunk loads. */
export function lazyNativeHandler(
  load: () => Promise<NativeHandler>,
  supportsUpdateSettings = false,
): NativeHandler {
  let loaded: NativeHandler | undefined;
  let loading: Promise<NativeHandler> | undefined;
  let pending: { settings: PluginSettings } | undefined;
  return {
    get loading() {
      return loading;
    },
    activate(scope, settings, adapter) {
      if (scope.signal.aborted) return;
      if (loaded) return loaded.activate?.(scope, settings, adapter);
      const activation = { settings };
      pending = activation;
      loading ??= load()
        .then((handler) => (loaded = handler))
        .finally(() => {
          loading = undefined;
        });
      return loading
        .then((handler) => {
          if (pending === activation) pending = undefined;
          if (!scope.signal.aborted) return handler.activate?.(scope, activation.settings, adapter);
        })
        .finally(() => {
          if (pending === activation) pending = undefined;
        });
    },
    ...(supportsUpdateSettings && {
      updateSettings(settings: PluginSettings) {
        if (pending) pending.settings = settings;
        else loaded?.updateSettings?.(settings);
      },
    }),
  };
}
