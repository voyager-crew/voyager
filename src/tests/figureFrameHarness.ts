/**
 * Runs the Deep Research figure responder in a jsdom frame, as the background
 * injects it, and delivers messages between page and frame as a browser does:
 * jsdom leaves `event.source` unset, which both sides check.
 */
import { installFigureFrameResponder } from '@/core/gemini/deepResearch/figureFrames';

type FrameWindow = Window & { eval(code: string): unknown; MessageEvent: typeof MessageEvent };

const pagePostMessage = window.postMessage;

/** Puts the responder in `frame` after `fill` has written the frame's document. */
export function installFigureResponder(
  frame: HTMLIFrameElement,
  fill: (frameDocument: Document) => void,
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
      frameWindow.dispatchEvent(new frameWindow.MessageEvent('message', { data, source: window })),
    );
  }) as Window['postMessage'];
  window.postMessage = ((data: unknown) => {
    setTimeout(() =>
      window.dispatchEvent(new MessageEvent('message', { data, source: frameWindow })),
    );
  }) as Window['postMessage'];
  // Serialized and run in the frame's own realm, like `scripting.executeScript`.
  frameWindow.eval(`(${installFigureFrameResponder.toString()})()`);
}

/** Gives the page its own `postMessage` back. */
export function restoreFigureMessaging(): void {
  window.postMessage = pagePostMessage;
}
