import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { StorageKeys } from '@/core/types/common';
import { ConversationExportService } from '@/features/export/services/ConversationExportService';
import type { ExportOptions } from '@/features/export/types/export';
import { PluginScope } from '@/features/plugins/runtime/pluginScope';
import { installFigureResponder, restoreFigureMessaging } from '@/tests/figureFrameHarness';
import { setCachedLanguage } from '@/utils/i18n';

import { activateGeminiDeepResearchExport } from '../pluginHandler';
import { buildReportFigures, findReportFigures } from '../reportFigures';

vi.mock('@/features/export/services/ImageExportPreferenceService', () => ({
  getSavedImageExportWidth: async () => 620,
  saveImageExportWidth: async () => {},
}));

const CHART =
  '<!DOCTYPE html><html><body><canvas id="c"></canvas><script>draw()</script></body></html>';
const SANDBOXED_CHART =
  '<!DOCTYPE html><html><body><svg></svg><script>plot()</script></body></html>';
const SANDBOX_SRC = 'https://abc-h1.scf.usercontent.goog/shim.html';
const NOT_INCLUDED =
  "*[Interactive figure 2 is not included: Voyager could not read it from Gemini's sandbox.]*";

function figure(frame: HTMLIFrameElement): HTMLElement {
  const preview = document.createElement('web-preview');
  preview.append(document.createElement('div'));
  preview.firstElementChild!.append(frame);
  return preview;
}

function frameWithSrcdoc(html: string): HTMLIFrameElement {
  const frame = document.createElement('iframe');
  frame.setAttribute('srcdoc', html);
  return frame;
}

function sandboxFrame(): HTMLIFrameElement {
  const frame = document.createElement('iframe');
  frame.src = SANDBOX_SRC;
  return frame;
}

/** A report whose figures sit between paragraphs: one readable, one in Gemini's sandbox. */
function renderReport(): void {
  document.body.innerHTML = `
    <deep-research-immersive-panel>
      <div class="markdown"><h1>Solar report</h1><p>Before</p><p>Between</p><p>After</p></div>
    </deep-research-immersive-panel>`;
  const [before, between] = Array.from(document.querySelectorAll('.markdown p'));
  before.after(figure(frameWithSrcdoc(CHART)));
  between.after(figure(sandboxFrame()));
}

function openReportMenu(): HTMLElement {
  const panel = document.createElement('div');
  panel.className = 'mat-mdc-menu-panel';
  panel.setAttribute('role', 'menu');
  panel.innerHTML = `
    <div class="mat-mdc-menu-content">
      <div data-test-id="share-button-tooltip-container"></div>
      <export-to-docs-button data-test-id="export-to-docs-button">
        <button role="menuitem" class="mat-mdc-menu-item menu-item-button">
          <span class="mat-mdc-menu-item-text">Export to Docs</span>
        </button>
      </export-to-docs-button>
    </div>`;
  document.body.appendChild(panel);
  return panel;
}

/** The settings in sync storage, where the export reads the language set in Voyager. */
function storeSettings(items: Record<string, unknown>): void {
  vi.spyOn(chrome.storage.sync, 'get').mockImplementation(
    (_keys: unknown, callback?: (result: Record<string, unknown>) => void) => {
      callback?.(items);
      return Promise.resolve(items);
    },
  );
}

let scope: PluginScope;

beforeEach(async () => {
  scope = new PluginScope();
  await setCachedLanguage('en');
  storeSettings({});
});

afterEach(async () => {
  await scope.dispose();
  // The dialog owns its keyboard listener independently of the menu plugin.
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
  restoreFigureMessaging();
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

/** Saves the report through the menu and returns what the export received. */
async function saveReport(
  format: string,
  beforeExport: () => void = () => {},
): Promise<{ text: string; options: ExportOptions }> {
  const exportReport = vi.spyOn(ConversationExportService, 'export').mockResolvedValue({
    success: true,
    format: format as ExportOptions['format'],
  });
  const panel = openReportMenu();
  activateGeminiDeepResearchExport(scope);
  await vi.waitFor(() =>
    expect(panel.querySelector('.gv-deep-research-save-report')).not.toBeNull(),
  );
  panel.querySelector<HTMLElement>('.gv-deep-research-save-report')!.click();
  await vi.waitFor(() => expect(document.querySelector('.gv-export-dialog')).not.toBeNull());
  const radio = document.querySelector<HTMLInputElement>(`input[value="${format}"]`)!;
  radio.checked = true;
  radio.dispatchEvent(new Event('change'));
  beforeExport();
  document.querySelector<HTMLButtonElement>('.gv-export-dialog-btn-primary')!.click();
  await vi.waitFor(() => expect(exportReport).toHaveBeenCalledOnce());
  const [turns, , options] = exportReport.mock.calls[0]!;
  return { text: turns[0]?.assistantContent?.text ?? '', options };
}

function figureSwitch(): HTMLElement | null {
  return document.querySelector<HTMLElement>('.gv-export-figures-section [role="switch"]');
}

describe('saving a Deep Research report with interactive figures', () => {
  it('saves a readable figure as an .html file linked where it stood', async () => {
    renderReport();

    const { text, options } = await saveReport('markdown');

    const order = [
      'Before',
      '[Interactive figure 1](assets/figure-001.html)',
      'Between',
      NOT_INCLUDED,
      'After',
    ].map((part) => text.indexOf(part));
    expect(order.every((index) => index >= 0)).toBe(true);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(options.markdownFiles).toEqual([{ path: 'assets/figure-001.html', content: CHART }]);
  });

  it('reads a figure from Gemini’s sandbox without asking for anything', async () => {
    renderReport();
    const sandboxFrame = document.querySelectorAll<HTMLIFrameElement>('web-preview iframe')[1]!;
    installFigureResponder(sandboxFrame, (frameDocument) => {
      const inner = frameDocument.createElement('iframe');
      inner.setAttribute('srcdoc', SANDBOXED_CHART);
      frameDocument.body.append(inner);
    });
    // Once: the shared runtime mock must not keep allowing access in later tests.
    const askAccess = vi
      .mocked(chrome.runtime.sendMessage)
      .mockResolvedValueOnce({ ok: true } as never);

    const { text, options } = await saveReport('markdown');

    expect(askAccess).toHaveBeenCalledWith({ type: 'gv.deepResearch.prepareFigureFrames' });
    expect(text).toContain('[Interactive figure 2](assets/figure-002.html)');
    expect(text).not.toContain('is not included');
    expect(options.markdownFiles).toEqual([
      { path: 'assets/figure-001.html', content: CHART },
      { path: 'assets/figure-002.html', content: SANDBOXED_CHART },
    ]);
  });

  it('writes the figure text in the language set in Voyager', async () => {
    storeSettings({ [StorageKeys.LANGUAGE]: 'zh' });
    renderReport();

    const { text } = await saveReport('markdown');

    expect(text).toContain('[交互式图表 1](assets/figure-001.html)');
    expect(text).toContain('*[交互式图表 2 未能导出：Voyager 没能从 Gemini 的沙盒页面读到它。]*');
    expect(text).not.toContain('Interactive figure');
  });

  it('writes the figure HTML into the note when the embed switch is on', async () => {
    renderReport();

    const { text, options } = await saveReport('markdown', () => figureSwitch()!.click());

    expect(text).toContain(`\`\`\`html\n${CHART}\n\`\`\``);
    expect(text).toContain(NOT_INCLUDED);
    expect(text).not.toContain('assets/figure-');
    expect(options.markdownFiles).toEqual([]);
  });

  it('leaves figures out of a text-only Markdown file instead of linking missing files', async () => {
    renderReport();

    const { text, options } = await saveReport('markdown', () =>
      document.querySelector<HTMLElement>('.gv-export-text-only-section [role="switch"]')!.click(),
    );

    expect(text).not.toContain('Interactive figure');
    expect(text).toContain('Between');
    expect(options.markdownFiles).toEqual([]);
  });

  it('keeps figures out of the other formats', async () => {
    renderReport();

    const { text, options } = await saveReport('json');

    expect(text).not.toContain('Interactive figure');
    expect(options.markdownFiles).toBeUndefined();
  });

  it('offers the embed switch only for a report that has figures', async () => {
    document.body.innerHTML = `
      <deep-research-immersive-panel>
        <div class="markdown"><h1>Plain</h1><p>Text</p></div>
      </deep-research-immersive-panel>`;

    await saveReport('markdown', () => expect(figureSwitch()).toBeNull());
  });
});

describe('buildReportFigures', () => {
  it('fences figure HTML longer than any backtick run inside it', () => {
    const html = '<pre>```js\nlet a = `x`;\n```</pre>';
    const root = document.createElement('div');
    root.append(figure(frameWithSrcdoc(html)));

    const { markdown } = buildReportFigures(findReportFigures(root), {
      mode: 'inline',
      textOnly: false,
      text: { link: (number) => `Figure ${number}`, notIncluded: (number) => `No ${number}` },
    });

    expect([...markdown.values()]).toEqual([`\`\`\`\`html\n${html}\n\`\`\`\``]);
  });
});
