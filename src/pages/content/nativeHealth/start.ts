import { registerSiteCheckDiagnostics } from '@/core/services/siteCheckDiagnostics';

import type { StopNativeFeature } from '../featureLifecycle';
import { nativeHealthReporter } from './index';

export function startNativeHealth(): StopNativeFeature {
  const stop = nativeHealthReporter.start();
  const unregister = registerSiteCheckDiagnostics('native', () => {
    const entries = nativeHealthReporter.getEntries();
    if (!entries.length) return null;
    return {
      warning: entries.some(({ status }) => status === 'broken') ? 'feature-failure' : undefined,
      rows: entries.map(({ feature, status }) => ({ key: feature, value: status })),
    };
  });
  return () => {
    unregister();
    stop();
  };
}
