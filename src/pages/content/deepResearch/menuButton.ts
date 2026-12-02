/**
 * Menu button injection module for Deep Research export
 */

import { isDeepResearchReportMenuPanel } from '@/core/gemini/deepResearch/reportSurface';
import { logger } from '@/core/services/LoggerService';
import { hasValidExtensionContext } from '@/core/utils/extensionContext';
import { ConversationExportService } from '@/features/export/services/ConversationExportService';
import {
  createContentExtractor,
  extractTurnContent,
} from '@/features/export/services/DOMContentExtractor';
import {
  getSavedImageExportWidth,
  saveImageExportWidth,
} from '@/features/export/services/ImageExportPreferenceService';
import type {
  ConversationMetadata,
  ChatTurn as ExportChatTurn,
  ExportFormat,
} from '@/features/export/types/export';
import { ExportDialog } from '@/features/export/ui/ExportDialog';
import { resolveExportErrorMessage } from '@/features/export/ui/ExportErrorMessage';
import {
  exportingProgressText,
  reportFinishedExport,
  showExportAlert,
  showExportProgress,
} from '@/features/export/ui/exportToasts';
import { createMarkdownSwitchSection } from '@/features/export/ui/markdownSwitchSection';
import packaged from '@/features/plugins/catalog/sites/gemini/selector-data/deep-research-packaged.json';
import type { Dispose, PluginScope } from '@/features/plugins/runtime/pluginScope';
import { getTranslationSync } from '@/utils/i18n';
import {
  type Translation,
  type TranslationKey,
  getLoadedTranslations,
  loadTranslations,
} from '@/utils/translations';

import { resolveExportAdapter } from '../export/adapter/platformAdapters';
import { readExportLanguage } from '../export/exportLocale';
import {
  createMenuItemFromNativeTemplate,
  updateMenuItemTemplateLabel,
} from '../shared/nativeMenuItemTemplate';
import { downloadMarkdown } from './download';
import { extractThinkingPanels } from './extractor';
import { hasSandboxedFigures, prepareFigureFrames, readSandboxedFigures } from './figureFrames';
import { formatToMarkdown } from './formatter';
import { extractDeepResearchReportTitle, findDeepResearchReportRoot } from './reportExtractor';
import { buildReportFigures, findReportFigures, withReportFigures } from './reportFigures';

const DOWNLOAD_BUTTON_CLASS = 'gv-deep-research-download';
const SAVE_REPORT_BUTTON_CLASS = 'gv-deep-research-save-report';
const INJECTED_BUTTON_CLASSES = [DOWNLOAD_BUTTON_CLASS, SAVE_REPORT_BUTTON_CLASS];
/** Conversation export's item in the same menu (`export/conversationMenuInjection.ts`). */
const CONVERSATION_EXPORT_ITEM_CLASS = 'gv-export-report-menu-btn';
// Gemini wraps its own items, so an injected direct child would otherwise be cloned first.
const TEMPLATE_EXCLUDED_CLASS_NAMES = [
  ...INJECTED_BUTTON_CLASSES,
  CONVERSATION_EXPORT_ITEM_CLASS,
  'share-button',
];

export interface DeepResearchMenuEntry {
  button: HTMLElement;
  release: Dispose;
}

export function updateDeepResearchMenuLabel(button: HTMLElement): void {
  const download = button.classList.contains(DOWNLOAD_BUTTON_CLASS);
  updateMenuItemTemplateLabel(
    button,
    getTranslationSync(download ? 'deepResearchDownload' : 'deepResearchSaveReport'),
    getTranslationSync(download ? 'deepResearchDownloadTooltip' : 'deepResearchSaveReportTooltip'),
  );
}

async function loadExportTranslations(): Promise<Translation> {
  const language = await readExportLanguage();
  try {
    return await loadTranslations(language);
  } catch (error) {
    // A failed optional locale must not discard an accepted export action.
    logger.warn('Could not load Deep Research export language', {
      language,
      error: String(error),
    });
    return getLoadedTranslations('en');
  }
}

/**
 * Handle download button click
 */
async function handleDownload(): Promise<void> {
  try {
    logger.debug('Extracting Deep Research thinking content');

    const content = extractThinkingPanels();
    if (!content) {
      console.warn('[Gemini Voyager] No thinking content found');
      // An empty download still needs a visible outcome, in the language selected at click time.
      const messages = await loadExportTranslations();
      const t = (key: TranslationKey): string => messages[key] ?? key;
      showExportAlert(t('deepResearchNoThinkingContent'), t, 'warning');
      return;
    }

    const markdown = await formatToMarkdown(content);
    downloadMarkdown(markdown);
  } catch (error) {
    console.error('[Gemini Voyager] Error handling download:', error);
  }
}

/**
 * Create menu button matching Material Design style
 */
function createMenuButtonFallback({
  text,
  tooltip,
  className,
  iconName,
}: {
  text: string;
  tooltip: string;
  className: string;
  iconName: string;
}): HTMLButtonElement {
  const button = document.createElement('button');
  button.className = `mat-mdc-menu-item mat-focus-indicator menu-item-button ${className}`;
  button.setAttribute('mat-menu-item', '');
  button.setAttribute('role', 'menuitem');
  button.setAttribute('tabindex', '0');
  button.setAttribute('aria-disabled', 'false');
  button.setAttribute('aria-label', tooltip);
  button.title = tooltip;

  // Create icon
  const icon = document.createElement('mat-icon');
  icon.className =
    'mat-icon notranslate menu-icon google-symbols mat-ligature-font mat-icon-no-color';
  icon.setAttribute('role', 'img');
  icon.setAttribute('fonticon', iconName);
  icon.setAttribute('aria-hidden', 'true');
  icon.textContent = '';

  // Create text span
  const span = document.createElement('span');
  span.className = 'mat-mdc-menu-item-text';
  span.textContent = text;

  // Create ripple effect
  const ripple = document.createElement('div');
  ripple.className = 'mat-ripple mat-mdc-menu-ripple';
  ripple.setAttribute('matripple', '');

  button.appendChild(icon);
  button.appendChild(span);
  button.appendChild(ripple);

  return button;
}

function createMenuButton(
  scope: PluginScope,
  menuContent: HTMLElement,
  className: string,
  iconName: string,
  onClick: () => Promise<void>,
): DeepResearchMenuEntry {
  const download = className === DOWNLOAD_BUTTON_CLASS;
  const text = getTranslationSync(download ? 'deepResearchDownload' : 'deepResearchSaveReport');
  const tooltip = getTranslationSync(
    download ? 'deepResearchDownloadTooltip' : 'deepResearchSaveReportTooltip',
  );
  const button =
    createMenuItemFromNativeTemplate({
      menuContent,
      injectedClassName: className,
      iconName,
      label: text,
      tooltip,
      excludedClassNames: TEMPLATE_EXCLUDED_CLASS_NAMES,
    }) ?? createMenuButtonFallback({ text, tooltip, className, iconName });

  const release = scope.on(button, 'click', (event) => {
    if (scope.isDisposed || !button.isConnected) return;
    event.preventDefault();
    event.stopPropagation();
    // Only admission belongs to this scope: an accepted native export must finish after disable.
    void onClick().catch((error: unknown) => {
      console.error('[Gemini Voyager] Failed to start Deep Research export:', error);
    });
  });
  menuContent.appendChild(button);
  return { button, release };
}

function sanitizeFilenamePart(value: string): string {
  const cleaned = value
    .trim()
    .replace(/[\\/:*?"<>|]/g, '')
    .replace(/\s+/g, '-')
    .replace(/\.+$/g, '')
    .slice(0, 80);
  return cleaned || 'deep-research-report';
}

function buildReportFilename(format: ExportFormat, title: string): string {
  const base = sanitizeFilenamePart(title || 'deep-research-report');
  if (format === 'json') return `${base}.json`;
  if (format === 'markdown') return `${base}.md`;
  if (format === 'pdf') return `${base}.pdf`;
  return `${base}.png`;
}

function handleSaveReport(messages: Translation): void {
  void (async () => {
    // A tab still running a copy from before Voyager reloaded reaches neither the
    // background nor the figure sandbox: ask for a refresh instead of a report with holes.
    if (!hasValidExtensionContext()) {
      const t = (key: TranslationKey): string => messages[key] ?? key;
      showExportAlert(`${t('update_refresh_title')}: ${t('update_refresh_body')}`, t, 'warning');
      return;
    }
    const reportRoot = findDeepResearchReportRoot();
    if (!reportRoot) {
      console.warn('[Gemini Voyager] Report content root not found');
      return;
    }

    const reportTitle = extractDeepResearchReportTitle(reportRoot);
    const metadata: ConversationMetadata = {
      url: location.href,
      exportedAt: new Date().toISOString(),
      count: 1,
      title: reportTitle,
    };

    const reportTurn: ExportChatTurn = {
      user: '',
      assistant: '',
      starred: false,
      omitEmptySections: true,
      assistantElement: reportRoot,
    };

    const initialImageWidth = await getSavedImageExportWidth();
    const t = (key: TranslationKey): string => messages[key] ?? key;
    const figureText = (key: TranslationKey) => (number: number) =>
      t(key).replace('{number}', String(number));
    const figureElements = findReportFigures(reportRoot);
    let embedFigures = false;
    const figureSections = figureElements.length
      ? [
          createMarkdownSwitchSection(
            'gv-export-figures-section',
            true,
            t('deepResearch_embedFigures'),
            t('deepResearch_embedFiguresHint'),
            (checked) => {
              embedFigures = checked;
            },
          ),
        ]
      : [];
    const dialog = new ExportDialog();
    dialog.show({
      onExport: async (
        format,
        fontSize,
        imageWidth,
        _promptHeading,
        _labels,
        _overrides,
        textOnly,
      ) => {
        // Text-only files mode leaves figures out; otherwise Markdown keeps them.
        const keepsFigures = format === 'markdown' && (embedFigures || textOnly !== true);
        // Started at once: the responders' rerun overlaps the start of the export.
        const sandboxReady =
          keepsFigures && hasSandboxedFigures(figureElements) ? prepareFigureFrames() : null;
        const progress = showExportProgress(exportingProgressText(t));
        try {
          if (format === 'image') {
            await saveImageExportWidth(imageWidth);
          }
          // What the sandbox delivered is kept either way; its frames are asked only within reach.
          const frameHtml = sandboxReady
            ? await readSandboxedFigures(figureElements, await sandboxReady)
            : undefined;
          const filename = buildReportFilename(format, reportTitle);
          // Deep Research is a Gemini-only surface; the Gemini dialect renders its $$ formulas.
          const adapter = resolveExportAdapter();
          // Only Markdown carries the figures; the other formats read the report as before.
          const figures =
            format === 'markdown'
              ? buildReportFigures(figureElements, {
                  mode: embedFigures ? 'inline' : 'files',
                  textOnly: textOnly === true,
                  text: {
                    link: figureText('deepResearch_figureLink'),
                    notIncluded: figureText('deepResearch_figureNotIncluded'),
                  },
                  frameHtml,
                })
              : null;
          const extractor = createContentExtractor(
            figures ? withReportFigures(adapter, figures) : adapter,
          );
          const turns = [extractTurnContent(reportTurn, extractor)];
          const resultPromise = ConversationExportService.export(turns, metadata, {
            format,
            filename,
            layout: 'document',
            fontSize,
            imageWidth,
            markdownTextOnly: textOnly,
            markdownFiles: figures?.files,
          });
          const minVisiblePromise = new Promise((resolve) => setTimeout(resolve, 420));
          const [result] = await Promise.all([resultPromise, minVisiblePromise]);
          if (!result.success) {
            showExportAlert(resolveExportErrorMessage(result.error, t), t);
          } else {
            reportFinishedExport(result, format, t);
          }
        } catch (error) {
          console.error('[Gemini Voyager] Report export error:', error);
          showExportAlert(resolveExportErrorMessage(error, t), t);
        } finally {
          progress.hide();
        }
      },
      onCancel: () => {},
      initialImageWidth,
      speakerLabelsEnabled: false,
      showTextOnlyOption: true,
      markdownSections: figureSections,
      translations: {
        title: t('deepResearchSaveReport'),
        selectFormat: t('export_dialog_select'),
        warning: '',
        safariCmdpHint: t('export_dialog_safari_cmdp_hint'),
        safariMarkdownHint: t('export_dialog_safari_markdown_hint'),
        cancel: t('pm_cancel'),
        export: t('pm_export'),
        fontSizeLabel: t('export_fontsize_label'),
        fontSizePreview: t('export_fontsize_preview'),
        imageWidthLabel: t('export_image_width_label'),
        imageWidthNarrow: t('export_image_width_narrow'),
        imageWidthMedium: t('export_image_width_medium'),
        imageWidthWide: t('export_image_width_wide'),
        promptHeadingLabel: t('export_markdown_prompt_heading'),
        promptHeadingHint: t('export_markdown_prompt_heading_hint'),
        textOnlyLabel: t('export_markdown_text_only'),
        textOnlyHint: t('export_markdown_text_only_hint'),
        formatRecommended: t('export_format_recommended'),
        formatDescriptions: {
          json: t('export_format_json_description'),
          markdown: t('export_format_markdown_description'),
          pdf: t('export_format_pdf_description'),
          image: t('export_format_image_description'),
        },
      },
    });
  })().catch((error: unknown) => {
    console.error('[Gemini Voyager] Failed to open report export dialog:', error);
  });
}

/** Synchronous labels and DOM; native export work begins only after a live click. */
export function injectDownloadButton(
  scope: PluginScope,
  menuPanel: HTMLElement,
): DeepResearchMenuEntry[] {
  if (scope.isDisposed || !menuPanel.isConnected || !isDeepResearchReportMenuPanel(menuPanel)) {
    return [];
  }
  const menuContent = menuPanel.querySelector<HTMLElement>(packaged['deepResearch.menuContent'])!;
  const entries: DeepResearchMenuEntry[] = [];
  if (!menuPanel.querySelector(`.${DOWNLOAD_BUTTON_CLASS}`)) {
    entries.push(
      createMenuButton(scope, menuContent, DOWNLOAD_BUTTON_CLASS, 'download', async () => {
        await handleDownload();
      }),
    );
  }
  if (!menuPanel.querySelector(`.${SAVE_REPORT_BUTTON_CLASS}`)) {
    entries.push(
      createMenuButton(scope, menuContent, SAVE_REPORT_BUTTON_CLASS, 'description', async () => {
        handleSaveReport(await loadExportTranslations());
      }),
    );
  }
  return entries;
}
