import type { ILogger } from '@/core/types/common';

import { type FormulaPayload, MATHML_NS } from './formulaCopyPayload';

/**
 * Copy text to clipboard using modern API with fallback
 */
export async function copyFormulaToClipboard(
  payload: FormulaPayload | Promise<FormulaPayload>,
  logger: ILogger,
  current: () => boolean,
): Promise<boolean> {
  if (navigator.clipboard?.write) {
    try {
      let items: Record<string, Blob | Promise<Blob>>;
      if (payload instanceof Promise) {
        // Register the write during the click, including on Safari. Only the blobs wait for Temml.
        items = {
          'text/plain': payload.then(({ text }) => new Blob([text], { type: 'text/plain' })),
          'text/html': payload.then(({ html, text }) => {
            const fallback = document.createElement('span');
            fallback.textContent = text;
            return new Blob([html ?? fallback.outerHTML], { type: 'text/html' });
          }),
        };
        if (ClipboardItem.supports?.('application/mathml+xml') !== false) {
          items['application/mathml+xml'] = payload.then(
            ({ text }) => new Blob([text], { type: 'application/mathml+xml' }),
          );
        }
      } else {
        const { text, html } = payload;
        items = { 'text/plain': new Blob([text], { type: 'text/plain' }) };
        if (html) {
          items['text/html'] = new Blob([html], { type: 'text/html' });
          if (
            html.includes(`xmlns:mml="${MATHML_NS}"`) &&
            ClipboardItem.supports?.('application/mathml+xml') !== false
          ) {
            items['application/mathml+xml'] = new Blob([text], { type: 'application/mathml+xml' });
          }
        }
      }
      await navigator.clipboard.write([new ClipboardItem(items)]);
      return true;
    } catch (error) {
      const { text } = payload instanceof Promise ? await payload : payload;
      if (!current()) return false;
      if (isMathMLClipboardUnsupported(error)) {
        return copyToClipboardLegacy(text, logger);
      }

      logger.error('Clipboard API failed, trying fallback', { error });
      return copyToClipboardLegacy(text, logger);
    }
  }

  const { text, html } = payload instanceof Promise ? await payload : payload;
  if (!current()) return false;
  // Fallback: If only writeText is available (no MIME support)
  if (navigator.clipboard?.writeText && !html) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (error) {
      logger.error('Clipboard API failed, trying fallback', { error });
      return current() && copyToClipboardLegacy(text, logger);
    }
  }

  // Fallback to execCommand for older browsers (text only)
  return copyToClipboardLegacy(text, logger);
}

/**
 * Legacy clipboard copy method using execCommand
 */
function copyToClipboardLegacy(text: string, logger: ILogger): boolean {
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    textarea.style.pointerEvents = 'none';

    document.body.appendChild(textarea);
    textarea.select();

    const success = document.execCommand('copy');
    document.body.removeChild(textarea);

    return success;
  } catch (error) {
    logger.error('Legacy clipboard copy failed', { error });
    return false;
  }
}

function isMathMLClipboardUnsupported(error: unknown): boolean {
  const name = getErrorName(error);
  const nameMatches = name === 'notallowederror' || name === 'notsupportederror';
  if (!nameMatches) {
    return false;
  }

  const message = getErrorMessage(error);
  if (!message) {
    return true;
  }

  const lowerMessage = message.toLowerCase();
  return lowerMessage.includes('mathml') || lowerMessage.includes('application/mathml+xml');
}

function getErrorMessage(error: unknown): string | null {
  if (error instanceof Error) {
    return error.message;
  }

  return typeof error === 'string' ? error : null;
}

function getErrorName(error: unknown): string | null {
  if (error instanceof DOMException) {
    return error.name.toLowerCase();
  }

  if (error instanceof Error) {
    return error.name.toLowerCase();
  }

  return null;
}
