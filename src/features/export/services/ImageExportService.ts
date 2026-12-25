/**
 * Image export service
 *
 * Generates a single PNG image from a rendered export document.
 * Uses DOM-to-image rendering and inlines remote images (best-effort).
 */
import { isSafari } from '@/core/utils/browser';

import { isEventLikeImageRenderError } from '../types/errors';
import {
  type ChatTurn,
  type ConversationMetadata,
  DEFAULT_EXPORT_SPEAKER_LABELS,
  DEFAULT_IMAGE_EXPORT_WIDTH,
  type ExportSpeakerLabels,
} from '../types/export';
import { renderElementToImageBlob } from './ImageRenderService';
import {
  EXPORT_IMAGE_FETCH_CONCURRENCY,
  MAX_EXPORT_IMAGE_COUNT,
  MAX_EXPORT_IMAGE_TOTAL_BYTES,
  fetchBoundedExportImage,
  mapWithConcurrency,
} from './boundedImageFetch';
import { buildConversationImageStyles, buildDocumentImageStyles } from './imageExportStyles';
import { rasterizeMermaidSvgImages } from './mermaidSvgImage';

export interface RenderableDocumentContent {
  title: string;
  url: string;
  exportedAt: string;
  markdown: string;
  html: string;
}

export class ImageExportService {
  private static readonly PRIMARY_RENDER_MAX_ATTEMPTS = 3;

  private static readonly PRIMARY_RENDER_RETRY_DELAY_MS = 260;

  static async export(
    turns: ChatTurn[],
    metadata: ConversationMetadata,
    options: {
      filename: string;
      fontSize?: number;
      imageWidth?: number;
      speakerLabels?: ExportSpeakerLabels;
      signal?: AbortSignal;
    },
  ): Promise<void> {
    const filename = options.filename.toLowerCase().endsWith('.png')
      ? options.filename
      : `${options.filename}.png`;

    const blob = await this.renderConversationBlob(turns, metadata, options);
    this.assertNotAborted(options.signal);
    this.downloadBlob(blob, filename);
  }

  static async exportDocument(
    content: RenderableDocumentContent,
    options: { filename: string; fontSize?: number; imageWidth?: number; signal?: AbortSignal },
  ): Promise<void> {
    const filename = options.filename.toLowerCase().endsWith('.png')
      ? options.filename
      : `${options.filename}.png`;

    const blob = await this.renderDocumentBlob(
      content,
      options.imageWidth,
      options.fontSize,
      options.signal,
    );
    this.assertNotAborted(options.signal);
    this.downloadBlob(blob, filename);
  }

  static async renderConversationBlob(
    turns: ChatTurn[],
    metadata: ConversationMetadata,
    options: {
      fontSize?: number;
      imageWidth?: number;
      speakerLabels?: ExportSpeakerLabels;
      signal?: AbortSignal;
    },
  ): Promise<Blob> {
    const container = this.createRenderContainer(
      turns,
      metadata,
      options.fontSize,
      options.imageWidth,
      options.speakerLabels,
    );
    return await this.renderContainerToBlob(container, options.signal);
  }

  static async renderDocumentBlob(
    content: RenderableDocumentContent,
    imageWidth?: number,
    fontSize?: number,
    signal?: AbortSignal,
  ): Promise<Blob> {
    const container = this.createDocumentRenderContainer(content, imageWidth, fontSize);
    return await this.renderContainerToBlob(container, signal);
  }

  private static createRenderContainer(
    turns: ChatTurn[],
    metadata: ConversationMetadata,
    fontSize?: number,
    imageWidth?: number,
    speakerLabels: ExportSpeakerLabels = DEFAULT_EXPORT_SPEAKER_LABELS,
  ): HTMLElement {
    const outer = document.createElement('div');
    outer.className = 'gv-image-export-container';
    Object.assign(outer.style, {
      position: 'fixed',
      left: '-10000px',
      top: '0',
      width: `${imageWidth ?? DEFAULT_IMAGE_EXPORT_WIDTH}px`,
      background: '#ffffff',
      color: '#111827',
      zIndex: '-1',
      pointerEvents: 'none',
    } as Partial<CSSStyleDeclaration>);

    const title = metadata.title || 'Conversation';
    const date = this.formatDate(metadata.exportedAt);
    const headerHtml = `
      <header class="gv-image-export-header">
        <h1 class="gv-image-export-title">${this.escapeHTML(title)}</h1>
        <div class="gv-image-export-meta">
          <div>${this.escapeHTML(date)}</div>
          <div><a href="${this.escapeAttr(metadata.url)}">${this.escapeHTML(metadata.url)}</a></div>
          <div>${metadata.count} conversation turns</div>
        </div>
      </header>
    `;

    const turnsHtml = turns
      .map((turn, idx) => {
        const turnIndex = idx + 1;
        const starred = turn.starred ? ' ⭐' : '';
        // A message read from the page that yielded no HTML renders as empty,
        // not as its plain text; only turns without a page element use the text.
        const userHtml =
          turn.userContent?.html || (turn.userElement ? '' : this.formatPlainTextAsHtml(turn.user));
        const assistantHtml =
          turn.assistantContent?.html ||
          (turn.assistantElement ? '' : this.formatPlainTextAsHtml(turn.assistant));

        if (!turn.omitEmptySections) {
          return `
          <article class="gv-image-export-turn">
            <div class="gv-image-export-turn-header">Turn ${turnIndex}${starred}</div>
            <section class="gv-image-export-block">
              <div class="gv-image-export-label">${this.escapeHTML(speakerLabels.user)}</div>
              <div class="gv-image-export-content">${userHtml || '<em>No content</em>'}</div>
            </section>
            <section class="gv-image-export-block">
              <div class="gv-image-export-label">${this.escapeHTML(speakerLabels.assistant)}</div>
              <div class="gv-image-export-content">${assistantHtml || '<em>No content</em>'}</div>
            </section>
          </article>
        `;
        }

        const hasUser = !!turn.userContent || !!turn.user.trim();
        const hasAssistant = !!turn.assistantContent || !!turn.assistant.trim();

        return `
          <article class="gv-image-export-turn">
            <div class="gv-image-export-turn-header">Turn ${turnIndex}${starred}</div>
            ${
              hasUser
                ? `
            <section class="gv-image-export-block">
              <div class="gv-image-export-label">${this.escapeHTML(speakerLabels.user)}</div>
              <div class="gv-image-export-content">${userHtml || '<em>No content</em>'}</div>
            </section>
            `
                : ''
            }
            ${
              hasAssistant
                ? `
            <section class="gv-image-export-block">
              <div class="gv-image-export-label">${this.escapeHTML(speakerLabels.assistant)}</div>
              <div class="gv-image-export-content">${assistantHtml || '<em>No content</em>'}</div>
            </section>
            `
                : ''
            }
          </article>
        `;
      })
      .join('\n');

    const footerHtml = `
      <footer class="gv-image-export-footer">
        <div>Exported from Voyager</div>
        <div>Generated on ${this.escapeHTML(date)}</div>
      </footer>
    `;

    const style = document.createElement('style');
    style.textContent = buildConversationImageStyles(fontSize);

    const doc = document.createElement('div');
    doc.className = 'gv-image-export-doc';
    doc.innerHTML = `${headerHtml}${turnsHtml}${footerHtml}`;

    outer.appendChild(style);
    outer.appendChild(doc);
    return outer;
  }

  private static createDocumentRenderContainer(
    content: RenderableDocumentContent,
    imageWidth?: number,
    fontSize?: number,
  ): HTMLElement {
    const outer = document.createElement('div');
    const baseFontSize = fontSize ?? 20;

    outer.className = 'gv-image-export-container';
    Object.assign(outer.style, {
      position: 'fixed',
      left: '-10000px',
      top: '0',
      width: `${imageWidth ?? DEFAULT_IMAGE_EXPORT_WIDTH}px`,
      background: '#ffffff',
      color: '#111827',
      zIndex: '-1',
      pointerEvents: 'none',
      fontSize: `${baseFontSize}px`,
    } as Partial<CSSStyleDeclaration>);

    const date = this.formatDate(content.exportedAt);
    const bodyHtml = content.html.trim() || this.formatPlainTextAsHtml(content.markdown);
    const headerHtml = `
      <header class="gv-image-export-header">
        <h1 class="gv-image-export-title">${this.escapeHTML(content.title || 'Deep Research Report')}</h1>
        <div class="gv-image-export-meta">
          <div>${this.escapeHTML(date)}</div>
          <div><a href="${this.escapeAttr(content.url)}">${this.escapeHTML(content.url)}</a></div>
        </div>
      </header>
    `;

    const footerHtml = `
      <footer class="gv-image-export-footer">
        <div>Exported from Voyager</div>
        <div>Generated on ${this.escapeHTML(date)}</div>
      </footer>
    `;

    const style = document.createElement('style');
    style.textContent = buildDocumentImageStyles();

    const doc = document.createElement('div');
    doc.className = 'gv-image-export-doc';
    doc.innerHTML = `${headerHtml}<main class="gv-image-export-report-content">${bodyHtml}</main>${footerHtml}`;

    outer.appendChild(style);
    outer.appendChild(doc);
    return outer;
  }

  private static assertNotAborted(signal?: AbortSignal): void {
    if (signal?.aborted) throw new DOMException('Export cancelled', 'AbortError');
  }

  private static async inlineImages(container: HTMLElement, signal?: AbortSignal): Promise<void> {
    const allImages = Array.from(container.querySelectorAll('img')) as HTMLImageElement[];
    const imgs = allImages.slice(0, MAX_EXPORT_IMAGE_COUNT);
    if (imgs.length === 0) return;

    const blobToDataUrl = async (blob: Blob): Promise<string | null> => {
      try {
        return await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onerror = () => reject(new Error('readAsDataURL failed'));
          reader.onload = () => resolve(String(reader.result || ''));
          reader.readAsDataURL(blob);
        });
      } catch {
        return null;
      }
    };

    const toDataUrl = async (url: string): Promise<string | null> => {
      const fetched = await fetchBoundedExportImage(url, budget, signal);
      return fetched ? await blobToDataUrl(fetched.blob) : null;
    };

    const budget = { remainingBytes: MAX_EXPORT_IMAGE_TOTAL_BYTES };
    await mapWithConcurrency(imgs, EXPORT_IMAGE_FETCH_CONCURRENCY, async (img) => {
      this.assertNotAborted(signal);
      let src = img.getAttribute('src') || '';
      // For Google images, request original size (=s0) instead of thumbnail
      if (
        /^https?:\/\//i.test(src) &&
        (src.includes('googleusercontent.com') || src.includes('ggpht.com'))
      ) {
        const sizePattern = /=[swh]\d+[^?#]*/;
        src = sizePattern.test(src) ? src.replace(sizePattern, '=s0') : src + '=s0';
      }
      const data = await toDataUrl(src);
      if (data) {
        try {
          img.src = data;
        } catch {
          /* ignore */
        }
      }
    });

    this.assertNotAborted(signal);
    await Promise.all(
      imgs.map((img) =>
        (img as HTMLImageElement & { decode?: () => Promise<void> }).decode?.().catch(() => {
          /* ignore */
        }),
      ),
    );
  }

  private static async renderWithSafariFallback(container: HTMLElement): Promise<Blob> {
    const primaryTarget =
      (container.querySelector('.gv-image-export-doc') as HTMLElement | null) || container;
    const maxPrimaryAttempts = isSafari() ? 1 : this.PRIMARY_RENDER_MAX_ATTEMPTS;
    return await renderElementToImageBlob(primaryTarget, {
      maxAttempts: maxPrimaryAttempts,
      retryDelayMs: this.PRIMARY_RENDER_RETRY_DELAY_MS,
      shouldRetry: (error) => this.shouldRetryPrimaryRender(error),
      enableSanitizedFallback: isSafari(),
      sanitizeSelector: 'img',
      shouldFallback: () => true,
    });
  }

  private static async renderContainerToBlob(
    container: HTMLElement,
    signal?: AbortSignal,
  ): Promise<Blob> {
    document.body.appendChild(container);

    try {
      await rasterizeMermaidSvgImages(container);
      this.assertNotAborted(signal);
      await this.inlineImages(container, signal);
      this.assertNotAborted(signal);
      return await this.renderWithSafariFallback(container);
    } finally {
      try {
        container.remove();
      } catch {
        /* ignore */
      }
    }
  }

  private static shouldRetryPrimaryRender(error: unknown): boolean {
    if (isEventLikeImageRenderError(error)) return true;

    if (error instanceof Error) {
      const message = error.message.toLowerCase();
      return message.includes('image') || message.includes('decode') || message.includes('network');
    }

    return false;
  }
  private static downloadBlob(blob: Blob, filename: string): void {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      try {
        document.body.removeChild(a);
      } catch {
        /* ignore */
      }
      URL.revokeObjectURL(url);
    }, 0);
  }

  private static escapeHTML(text: string): string {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
  }

  private static escapeAttr(text: string): string {
    return String(text)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  private static formatPlainTextAsHtml(text: string): string {
    const safe = this.escapeHTML(text || '');
    if (!safe.trim()) return '<em>No content</em>';
    const paras = safe
      .split(/\n\n+/)
      .map((p) => p.replace(/\n/g, '<br>'))
      .map((p) => `<p>${p}</p>`);
    return paras.join('');
  }

  private static formatDate(iso: string): string {
    try {
      const d = new Date(iso);
      return d.toLocaleString('en-US', {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return iso;
    }
  }
}
