import { useLayoutEffect, useMemo, useRef, useState } from 'react';

import { Copy, Download, X } from 'lucide-react';

import type { NativeHealthEntry } from '@/core/gemini/nativeHealth';
import {
  type DiagnosticPluginInput,
  type VoyagerDiagnosticsPayload,
  buildVoyagerDiagnostics,
  copyVoyagerDiagnosticsMarkdown,
  downloadVoyagerDiagnostics,
  formatVoyagerDiagnosticsMarkdown,
} from '@/core/services/DiagnosticsExportService';

import { Button } from '../../../components/ui/button';
import { CardTitle } from '../../../components/ui/card';
import { useLanguage } from '../../../contexts/LanguageContext';

export interface DiagnosticsExportCardProps {
  activeUrl: string;
  loading?: boolean;
  /** Gemini anchors the active page could not find (empty when healthy). */
  nativeHealth?: readonly NativeHealthEntry[];
  plugins: readonly DiagnosticPluginInput[];
}

type CopyStatus = 'copying' | 'error' | 'idle' | 'success';

export function DiagnosticsExportCard({
  activeUrl,
  loading = false,
  nativeHealth = [],
  plugins,
}: DiagnosticsExportCardProps) {
  const { t } = useLanguage();
  const [payload, setPayload] = useState<VoyagerDiagnosticsPayload | null>(null);
  const [copyStatus, setCopyStatus] = useState<CopyStatus>('idle');
  const previewBtnRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLElement>(null);
  const markdown = useMemo(
    () => (payload ? formatVoyagerDiagnosticsMarkdown(payload) : ''),
    [payload],
  );

  const closeDialog = (): void => {
    setPayload(null);
    previewBtnRef.current?.focus();
  };

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!payload || !dialog) return;
    dialog.querySelector('button')?.focus();
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        closeDialog();
        return;
      }
      if (event.key !== 'Tab' || event.altKey || event.ctrlKey || event.metaKey) return;
      const controls = Array.from(
        dialog.querySelectorAll<HTMLElement>(':is(button, textarea):not(:disabled)'),
      );
      if (!controls.length) return;
      const current = controls.indexOf(document.activeElement as HTMLElement);
      const next = event.shiftKey
        ? current <= 0
          ? controls.length - 1
          : current - 1
        : (current + 1) % controls.length;
      event.preventDefault();
      controls[next].focus();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [payload]);

  const handlePreview = (): void => {
    setPayload(buildVoyagerDiagnostics({ activeUrl, nativeHealth, plugins }));
    setCopyStatus('idle');
  };

  const handleCopy = async (): Promise<void> => {
    if (!payload) return;
    setCopyStatus('copying');
    try {
      await copyVoyagerDiagnosticsMarkdown(payload);
      setCopyStatus('success');
    } catch {
      setCopyStatus('error');
    }
  };

  const copyLabel =
    copyStatus === 'copying'
      ? t('diagnosticsCopying')
      : copyStatus === 'success'
        ? t('diagnosticsCopied')
        : t('diagnosticsCopyMarkdown');

  return (
    <>
      <div className="border-border/70 bg-card flex items-center gap-3 rounded-xl border p-3">
        <div className="min-w-0 flex-1">
          <CardTitle>{t('diagnosticsTitle')}</CardTitle>
          <p className="text-muted-foreground mt-0.5 text-[11px] leading-snug">
            {t('diagnosticsHint')}
          </p>
        </div>
        <Button
          ref={previewBtnRef}
          type="button"
          variant="outline"
          size="sm"
          className="shrink-0 px-2.5 text-xs"
          disabled={loading}
          onClick={handlePreview}
        >
          {t('diagnosticsPreview')}
        </Button>
      </div>

      {payload && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-3"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeDialog();
          }}
        >
          <section
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="diagnostics-dialog-title"
            className="border-border bg-background flex max-h-[calc(100vh-1.5rem)] w-full max-w-lg flex-col overflow-hidden rounded-2xl border shadow-2xl"
          >
            <div className="border-border/70 flex items-start justify-between gap-3 border-b px-4 py-3">
              <div className="min-w-0">
                <h2 id="diagnostics-dialog-title" className="text-sm font-semibold">
                  {t('diagnosticsPreviewTitle')}
                </h2>
                <p className="text-muted-foreground mt-0.5 text-[11px] leading-snug">
                  {t('diagnosticsPrivacyNote')}
                </p>
              </div>
              <button
                type="button"
                className="text-muted-foreground hover:text-foreground focus-visible:ring-ring shrink-0 rounded-md p-1 transition-colors focus-visible:ring-2 focus-visible:outline-none"
                onClick={closeDialog}
                aria-label={t('diagnosticsClose')}
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>

            <div className="min-h-0 flex-1 p-3">
              <textarea
                readOnly
                dir="ltr"
                wrap="off"
                spellCheck={false}
                value={markdown}
                aria-label={t('diagnosticsPreviewTitle')}
                onFocus={(event) => event.currentTarget.select()}
                className="border-border bg-muted/35 text-foreground focus-visible:border-ring/70 focus-visible:ring-ring/30 h-[min(16rem,calc(100vh-12rem))] min-h-40 w-full resize-none overflow-auto rounded-lg border p-3 font-mono text-[10px] leading-relaxed focus-visible:ring-2 focus-visible:outline-none"
              />
              {copyStatus === 'error' && (
                <p className="text-warning mt-2 text-[11px]" role="status">
                  {t('diagnosticsCopyFailed')}
                </p>
              )}
            </div>

            <div className="border-border/70 flex items-center justify-end gap-2 border-t px-3 py-3">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="shrink-0 gap-1.5 text-xs"
                onClick={() => downloadVoyagerDiagnostics(payload)}
              >
                <Download className="size-3.5 shrink-0" aria-hidden="true" />
                {t('diagnosticsDownloadJson')}
              </Button>
              <Button
                type="button"
                size="sm"
                className="shrink-0 gap-1.5 text-xs"
                disabled={copyStatus === 'copying'}
                onClick={() => void handleCopy()}
              >
                <Copy className="size-3.5 shrink-0" aria-hidden="true" />
                {copyLabel}
              </Button>
            </div>
          </section>
        </div>
      )}
    </>
  );
}
