import type { ComponentProps } from 'react';

import type { TranslationKey } from '@/utils/translations';

import { DiagnosticsExportCard } from './components/DiagnosticsExportCard';
import { PopupFooter } from './components/PopupFooter';
import { UndoToast } from './components/UndoToast';
import type { useUndoToast } from './hooks/useUndoToast';

export interface PopupFooterAreaProps {
  readonly extVersion: ComponentProps<typeof PopupFooter>['extVersion'];
  readonly releaseUrl: ComponentProps<typeof PopupFooter>['releaseUrl'];
  readonly language: string;
  readonly activeUrl: string;
  readonly diagnosticsLoading: boolean;
  readonly nativeHealth: ComponentProps<typeof DiagnosticsExportCard>['nativeHealth'];
  readonly diagnosticPlugins: ComponentProps<typeof DiagnosticsExportCard>['plugins'];
  readonly undoToast: ReturnType<typeof useUndoToast>;
  readonly rtl?: 'rtl';
  readonly t: (key: TranslationKey) => string;
}

export function PopupFooterArea({
  extVersion,
  releaseUrl,
  language,
  activeUrl,
  diagnosticsLoading,
  nativeHealth,
  diagnosticPlugins,
  undoToast,
  rtl,
  t,
}: PopupFooterAreaProps) {
  return (
    <>
      <PopupFooter extVersion={extVersion} releaseUrl={releaseUrl} language={language} t={t}>
        <DiagnosticsExportCard
          activeUrl={activeUrl}
          loading={diagnosticsLoading}
          nativeHealth={nativeHealth}
          plugins={diagnosticPlugins}
        />
      </PopupFooter>
      <UndoToast
        offer={undoToast.offer}
        undoLabel={t('pluginToggleUndo')}
        onUndo={undoToast.undo}
        onHover={undoToast.setHovered}
        onFocusInside={undoToast.setFocused}
        containerRef={undoToast.containerRef}
        dir={rtl}
      />
    </>
  );
}
