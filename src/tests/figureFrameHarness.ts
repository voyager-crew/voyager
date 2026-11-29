/**
 * Runs the Deep Research figure responder in a jsdom frame, as the manifest
 * injects it, and delivers messages between page and frame as a browser does:
 * jsdom leaves `event.source` and `event.origin` unset, which both sides check.
 */
import { installFigureFrameResponder } from '@/pages/content/deepResearch/figureFrameResponder';

type FrameWindow = Window & { eval(code: string): unknown; MessageEvent: typeof MessageEvent };

/** Where the frame's messages to the page come from: a figure's sandbox page. */
export const SANDBOX_PAGE_ORIGIN = 'https://figure-h1.scf.usercontent.goog';

const pagePostMessage = window.postMessage;

/** Starts the responder's top-frame part in the page, as the manifest does at document_start. */
export function installFigureKeeper(): void {
  installFigureFrameResponder();
}

/**
 * Puts the responder in `frame` after `fill` has written the frame's document.
 * `url` is the address the responder sees, such as the sandbox page's: jsdom
 * frames stay at `about:blank`.
 */
export function installFigureResponder(
  frame: HTMLIFrameElement,
  fill: (frameDocument: Document) => void,
  { url }: { url?: string } = {},
): void {
  const frameWindow = frame.contentWindow as FrameWindow;
  // jsdom loads no sandbox URL: start from the empty page the sandbox would serve.
  if (!frameWindow.document.body) {
    frameWindow.document.open();
    frameWindow.document.write('<!DOCTYPE html><html><head></head><body></body></html>');
    frameWindow.document.close();
  }
  fill(frameWindow.document);
  frameWindow.postMessage = ((data: unknown) => {
    setTimeout(() =>
      frameWindow.dispatchEvent(
        new frameWindow.MessageEvent('message', { data, source: window, origin: location.origin }),
      ),
    );
  }) as Window['postMessage'];
  window.postMessage = ((data: unknown) => {
    setTimeout(() =>
      window.dispatchEvent(
        new MessageEvent('message', { data, source: frameWindow, origin: SANDBOX_PAGE_ORIGIN }),
      ),
    );
  }) as Window['postMessage'];
  // Serialized and run in the frame's own realm, like a content script.
  const run = `(${installFigureFrameResponder.toString()})()`;
  frameWindow.eval(url ? `((location) => ${run})(new URL(${JSON.stringify(url)}))` : run);
}

/** Hands `frame` a message from `origin`, as Gemini delivers a figure to its sandbox page. */
export function deliverToFrame(frame: HTMLIFrameElement, data: unknown, origin: string): void {
  const frameWindow = frame.contentWindow as FrameWindow;
  frameWindow.dispatchEvent(
    new frameWindow.MessageEvent('message', { data, origin, source: window }),
  );
}

/** Gives the page its own `postMessage` back. */
export function restoreFigureMessaging(): void {
  window.postMessage = pagePostMessage;
}
