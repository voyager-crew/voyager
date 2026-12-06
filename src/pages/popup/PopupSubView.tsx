import { type CSSProperties, Suspense, lazy } from 'react';

import { useLanguage } from '@/contexts/LanguageContext';

const LazyStarredHistory = lazy(() =>
  import('./components/StarredHistory').then((mod) => ({ default: mod.StarredHistory })),
);
const LazyStorageManager = lazy(() =>
  import('./components/StorageManager').then((mod) => ({ default: mod.StorageManager })),
);
export function PopupSubView({
  view,
  style,
  sourceTabId,
  onClose,
  onManageHighlights,
}: {
  view: 'starred' | 'storage';
  style?: CSSProperties;
  sourceTabId?: number;
  onClose: () => void;
  onManageHighlights: () => void;
}) {
  const { t } = useLanguage();
  return (
    <div style={style}>
      <Suspense
        fallback={
          <div
            className="bg-background text-muted-foreground flex h-[600px] w-[min(100%,360px)] items-center justify-center text-sm"
            role="status"
          >
            {t('loading')}
          </div>
        }
      >
        {view === 'starred' ? (
          <LazyStarredHistory sourceTabId={sourceTabId} onClose={onClose} />
        ) : (
          <LazyStorageManager onClose={onClose} onManageHighlights={onManageHighlights} />
        )}
      </Suspense>
    </div>
  );
}
