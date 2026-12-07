import { getVoyagerBuildTarget, supportsOptionalHostPermissions } from '@/core/utils/browser';
import type { TranslationKey } from '@/utils/translations';

import { Button } from '../../../components/ui/button';
import { Card, CardContent } from '../../../components/ui/card';
import { Switch } from '../../../components/ui/switch';
import { GOOGLE_AI_BRIDGE_SITES, useGoogleAiBridgeAccess } from '../hooks/useBridgeStatus';

export interface GoogleAiBridgeCardProps {
  readonly t: (key: TranslationKey) => string;
  readonly order?: number;
}

/**
 * Toggle and host-permission controls for the 4 Google AI Local Bridge sites
 * (`gemini`, `flow`, `flowmusic`, `notebooklm`) sharing `127.0.0.1:47321`.
 */
export function GoogleAiBridgeCard({ t, order = 100 }: GoogleAiBridgeCardProps) {
  if (getVoyagerBuildTarget() === 'safari') return null;
  return <GoogleAiBridgeCardBody t={t} order={order} />;
}

function GoogleAiBridgeCardBody({ t, order = 100 }: GoogleAiBridgeCardProps) {
  const { enabledBySite, permissionBySite, errorKey, toggleSite, grantAccess } =
    useGoogleAiBridgeAccess();
  const unsupported = !supportsOptionalHostPermissions();

  return (
    <Card style={{ order }} className="p-4" data-testid="google-ai-bridge-card">
      <CardContent className="p-0">
        <p className="text-sm font-medium">{t('bridgeGoogleAiTitle')}</p>
        <p className="text-muted-foreground mt-1 text-xs">{t('bridgeGoogleAiHint')}</p>
        {unsupported && (
          <p className="text-muted-foreground mt-1 text-xs">{t('bridgeUnsupportedFirefox')}</p>
        )}
        <div className="border-border/60 divide-border/60 mt-3 divide-y rounded-lg border px-3">
          {GOOGLE_AI_BRIDGE_SITES.map((entry) => {
            const enabled = enabledBySite[entry.site];
            const hasPermission = permissionBySite[entry.site];
            const label = t(entry.labelKey);
            return (
              <div
                key={entry.site}
                data-bridge-site={entry.site}
                className="flex items-center justify-between gap-3 py-2.5"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                    <span className="text-xs font-medium">{label}</span>
                    <span className="text-muted-foreground text-[11px]">{entry.hostLabel}</span>
                    {enabled && hasPermission && (
                      <span className="bg-primary/10 text-primary rounded-full px-1.5 py-0.5 text-[10px] leading-none font-medium">
                        {t('bridgeSiteReady')}
                      </span>
                    )}
                  </div>
                  {enabled && !hasPermission && (
                    <div className="mt-1 flex items-center gap-2">
                      <span className="text-warning text-[11px]">
                        {t('bridgeSitePermissionNeeded')}
                      </span>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-6 px-2 text-[11px]"
                        onClick={() => void grantAccess(entry)}
                      >
                        {t('bridgeSiteGrantAccess')}
                      </Button>
                    </div>
                  )}
                </div>
                <Switch
                  size="sm"
                  checked={enabled}
                  disabled={!entry.staticallyGranted && unsupported && !enabled}
                  onChange={(event) => void toggleSite(entry, event.target.checked)}
                  aria-label={label}
                />
              </div>
            );
          })}
        </div>
        {errorKey && (
          <p role="status" className="text-destructive mt-2 text-[11px] leading-snug">
            {t(errorKey)}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
