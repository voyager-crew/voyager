/**
 * Reads the Deep Research figures Gemini draws in its sandbox, from the figure
 * responders in their frames (`@/core/gemini/deepResearch/figureFrames`): first
 * what a responder reported Gemini delivered, then what it answers at export.
 */
import {
  DELIVERED_FIGURES_KEY,
  FIGURE_HTML_REQUEST,
  FIGURE_HTML_RESPONSE,
  PREPARE_FIGURE_FRAMES_MESSAGE,
} from '@/core/gemini/deepResearch/figureFrames';
import { logger } from '@/core/services/LoggerService';

/** A frame silent this long counts as unreadable; its responder waits 1.5 s on a child. */
const FIGURE_HTML_TIMEOUT_MS = 2500;

/** The HTML Gemini delivered to this frame, as the responders kept it; by export the frame may show none of it. */
function deliveredFigure(frame: HTMLIFrameElement): string | undefined {
  const kept: unknown = Reflect.get(window, DELIVERED_FIGURES_KEY);
  if (!(kept instanceof WeakMap) || !frame.contentWindow) return undefined;
  const html: unknown = kept.get(frame.contentWindow);
  return typeof html === 'string' ? html : undefined;
}

/** The figure's frame when the page does not hold its HTML (no `srcdoc`). */
function sandboxedFrame(figure: Element): HTMLIFrameElement | null {
  const frame = figure.querySelector('iframe');
  return frame && !frame.getAttribute('srcdoc')?.trim() ? frame : null;
}

export function hasSandboxedFigures(figures: readonly Element[]): boolean {
  return figures.some((figure) => sandboxedFrame(figure) !== null);
}

/** Runs the responders again in the sandbox's frames. Never rejects; false when the sandbox is out of reach. */
export async function prepareFigureFrames(): Promise<boolean> {
  let error: unknown = 'no_response';
  try {
    const response = (await chrome.runtime.sendMessage({
      type: PREPARE_FIGURE_FRAMES_MESSAGE,
    })) as { ok?: unknown; error?: unknown } | undefined;
    if (response?.ok === true) return true;
    error = response?.error ?? error;
  } catch (caught) {
    error = caught instanceof Error ? caught.message : caught;
  }
  logger.warn('Deep Research figures: no access to Gemini’s sandbox', { error: String(error) });
  return false;
}

/** The HTML the frame's responder answers with; null when it answers none or stays silent. */
export function requestFigureHtml(
  frame: HTMLIFrameElement,
  timeoutMs = FIGURE_HTML_TIMEOUT_MS,
): Promise<string | null> {
  const target = frame.contentWindow;
  if (!target) return Promise.resolve(null);
  const id = `gv-figure-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return new Promise((resolve) => {
    let timer = 0;
    const onMessage = (event: MessageEvent) => {
      const data = event.data as { type?: unknown; id?: unknown; html?: unknown };
      // Only this frame's answer to this request.
      if (event.source !== target || data?.type !== FIGURE_HTML_RESPONSE || data.id !== id) return;
      finish(typeof data.html === 'string' && data.html.trim() ? data.html : null);
    };
    const finish = (html: string | null) => {
      window.clearTimeout(timer);
      window.removeEventListener('message', onMessage);
      resolve(html);
    };
    timer = window.setTimeout(() => finish(null), timeoutMs);
    window.addEventListener('message', onMessage);
    // The sandbox's origin is opaque or unknown here, so no target origin can be named.
    target.postMessage({ type: FIGURE_HTML_REQUEST, id }, '*');
  });
}

/**
 * The HTML of each sandboxed figure: what Gemini delivered to its frame, or what
 * the frame answers; `askFrames` false asks none, when the sandbox is out of reach.
 */
export async function readSandboxedFigures(
  figures: readonly Element[],
  askFrames = true,
): Promise<Map<Element, string>> {
  const read = new Map<Element, string>();
  await Promise.all(
    figures.map(async (figure, index) => {
      const frame = sandboxedFrame(figure);
      if (!frame) return;
      const kept = deliveredFigure(frame);
      if (kept) {
        read.set(figure, kept);
        return;
      }
      if (!askFrames) return;
      const html = await requestFigureHtml(frame);
      if (html) read.set(figure, html);
      else
        logger.warn('Deep Research figure: its sandbox frame gave no HTML', {
          figure: index + 1,
          src: frame.getAttribute('src') ?? '',
          sandbox: frame.getAttribute('sandbox') ?? '',
        });
    }),
  );
  return read;
}
