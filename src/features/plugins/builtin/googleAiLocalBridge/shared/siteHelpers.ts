/**
 * Reusable DOM, login, file-input and field-value injection, and Markdown
 * extraction helpers shared by the Google AI site runtimes.
 */
import type { BlobRef } from '@/features/bridge/protocol';

import { fetchBlobFile } from './blobRelay';
import { isEnabledButton, isRendered, normalizeForCompare, queryAll } from './domUtils';
import type { OpContext } from './opContext';

export const RECENT_INPUT_MS = 8_000;
export const PROGRESS_EVERY_MS = 15_000;

const LOGIN_SELECTOR = [
  'a[href*="accounts.google.com"]',
  'a[aria-label*="登录"]',
  'a[aria-label*="Sign in" i]',
  'button[aria-label*="登录"]',
  'button[aria-label*="Sign in" i]',
].join(', ');

const LOGIN_TEXT_RE = /^(?:登录|sign\s*in|log\s*in)$/i;

/** Detect whether the page currently displays a Google sign-in prompt or redirect. */
export function hasGoogleLoginControl(doc: Document = document): boolean {
  if (location.hostname === 'accounts.google.com') return true;
  if (queryAll<HTMLElement>(doc, LOGIN_SELECTOR).some(isRendered)) return true;
  return queryAll<HTMLElement>(doc, 'a, button').some((el) => {
    if (!isRendered(el)) return false;
    return LOGIN_TEXT_RE.test(normalizeForCompare(el.textContent ?? ''));
  });
}

/** Pull blobs chunk-by-chunk from the background and verify sha256 before touching the DOM. */
export async function pullBlobsAsFiles(
  ctx: OpContext,
  blobs: readonly BlobRef[],
  readChunk: Parameters<typeof fetchBlobFile>[2],
): Promise<{ files: File[]; totalBytes: number }> {
  const names = blobs.map((b) => b.name);
  if (new Set(names.map((n) => n.toLowerCase())).size !== names.length) {
    ctx.fail('bad-request', 'Attachment names must differ.', { names });
  }
  const totalBytes = blobs.reduce((sum, b) => sum + b.size, 0);
  let done = 0;
  const files: File[] = [];
  for (const blob of blobs) {
    const before = done;
    files.push(
      await fetchBlobFile(ctx, blob, readChunk, (bytes) => {
        done = before + bytes;
        ctx.progress({ phase: 'transfer', bytes: done, total: totalBytes });
      }),
    );
  }
  return { files, totalBytes };
}

/** Assign `files` to a `<input type="file">` via `DataTransfer` and dispatch `input` + `change`. */
export function injectFilesIntoInput(
  ctx: OpContext,
  input: HTMLInputElement,
  files: readonly File[],
  siteLabel: string,
): void {
  if (files.length > 1 && !input.multiple) {
    ctx.fail('selector-missing', `The ${siteLabel} file input accepts only one file at a time.`);
  }
  const transfer = new DataTransfer();
  for (const file of files) transfer.items.add(file);
  ctx.guard();
  input.files = transfer.files;
  if (input.files?.length !== files.length) {
    ctx.fail('unverified', `${siteLabel} file input did not accept the files.`, { stage: 'input' });
  }
  ctx.dispatch(input, new Event('input', { bubbles: true }));
  ctx.dispatch(input, new Event('change', { bubbles: true }));
}

/**
 * Set a field the way typing does: the prototype's setter, then `input` and
 * `change`, so Angular's form and range sliders see the new value.
 */
export function setFieldValue(
  ctx: OpContext,
  field: HTMLInputElement | HTMLTextAreaElement,
  value: string,
): void {
  const proto =
    field instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  ctx.guard();
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  if (setter) setter.call(field, value);
  else field.value = value;
  ctx.dispatch(field, new Event('input', { bubbles: true }));
  ctx.dispatch(field, new Event('change', { bubbles: true }));
}

export function isButtonClickable(btn: HTMLElement | null): btn is HTMLElement {
  return Boolean(btn && isRendered(btn) && isEnabledButton(btn));
}

/** Extract visible text skipping Material/Gem icons, SVGs, and `aria-hidden="true"` nodes. */
export function cleanTextWithoutIcons(el: Element): string {
  const walk = (node: Node): string => {
    if (node.nodeType === Node.TEXT_NODE) return node.nodeValue ?? '';
    if (!(node instanceof Element)) return '';
    const tag = node.tagName.toLowerCase();
    if (
      tag === 'mat-icon' ||
      tag === 'gem-icon' ||
      tag === 'svg' ||
      node.getAttribute('aria-hidden') === 'true'
    ) {
      return '';
    }
    const inner = Array.from(node.childNodes).map(walk).join('');
    return tag === 'br' ? ' ' : inner;
  };
  return normalizeForCompare(walk(el));
}

/** Visible option label without icon ligatures, falling back to aria-label/title/tooltip. */
export function visibleOptionText(el: Element): string {
  return (
    cleanTextWithoutIcons(el) ||
    normalizeForCompare(
      el.getAttribute('aria-label') ??
        el.getAttribute('title') ??
        el.getAttribute('mattooltip') ??
        '',
    )
  );
}

export function buttonLabelText(el: Element): string {
  const seen = new Set<string>();
  const parts: string[] = [];
  for (const raw of [
    el.getAttribute('aria-label'),
    el.getAttribute('title'),
    el.getAttribute('mattooltip'),
    cleanTextWithoutIcons(el),
  ]) {
    const norm = normalizeForCompare(raw ?? '');
    if (norm && !seen.has(norm)) {
      seen.add(norm);
      parts.push(norm);
    }
  }
  return parts.join(' ');
}

/** Lightweight DOM-to-Markdown serializer preserving headings, lists, code blocks, and links. */
export function elementToMarkdown(root: Element): string {
  const walk = (node: Node): string => {
    if (node.nodeType === Node.TEXT_NODE) return node.nodeValue ?? '';
    if (!(node instanceof Element)) return '';
    const tag = node.tagName.toLowerCase();
    if (tag === 'style' || tag === 'script' || tag === 'svg' || tag === 'button') return '';
    if (tag === 'br') return '\n';
    if (tag === 'hr') return '\n---\n';
    if (tag === 'pre') {
      const code = node.querySelector('code');
      const langClass = code?.className ?? '';
      const lang = /language-([a-z0-9_-]+)/i.exec(langClass)?.[1] ?? '';
      const body = (code ?? node).textContent ?? '';
      return `\n\`\`\`${lang}\n${body.replace(/\n$/, '')}\n\`\`\`\n\n`;
    }
    if (tag === 'code') {
      return `\`${(node.textContent ?? '').replace(/`/g, '\\`')}\``;
    }
    if (tag === 'a') {
      const text = normalizeForCompare(Array.from(node.childNodes).map(walk).join(''));
      const href = node.getAttribute('href')?.trim();
      if (!text) return '';
      return href ? `[${text}](${href})` : text;
    }
    if (tag === 'strong' || tag === 'b') {
      const inner = Array.from(node.childNodes).map(walk).join('').trim();
      return inner ? `**${inner}**` : '';
    }
    if (tag === 'em' || tag === 'i') {
      const inner = Array.from(node.childNodes).map(walk).join('').trim();
      return inner ? `*${inner}*` : '';
    }
    const inner = Array.from(node.childNodes).map(walk).join('');
    if (/^h[1-6]$/.test(tag)) {
      const level = Number(tag[1]);
      const clean = normalizeForCompare(inner);
      return clean ? `\n${'#'.repeat(level)} ${clean}\n\n` : '';
    }
    if (tag === 'li') {
      const parentOrdered = node.parentElement?.tagName.toLowerCase() === 'ol';
      const prefix = parentOrdered ? '1. ' : '- ';
      const clean = inner.trim();
      return clean ? `${prefix}${clean}\n` : '';
    }
    if (tag === 'ul' || tag === 'ol') return `\n${inner}\n`;
    if (tag === 'blockquote') {
      const lines = inner
        .trim()
        .split('\n')
        .map((l) => `> ${l}`);
      return `\n${lines.join('\n')}\n\n`;
    }
    if (tag === 'p' || tag === 'div' || tag === 'section' || tag === 'article') {
      const trimmed = inner.trim();
      return trimmed ? `${trimmed}\n\n` : '';
    }
    return inner;
  };

  return walk(root)
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function chipMatchesName(chip: Element, name: string): boolean {
  const needle = normalizeForCompare(name).toLowerCase();
  const hay = normalizeForCompare(
    [
      chip.textContent,
      chip.getAttribute('aria-label'),
      chip.getAttribute('title'),
      chip.querySelector('img')?.getAttribute('alt'),
    ]
      .filter(Boolean)
      .join(' '),
  ).toLowerCase();
  return hay.includes(needle);
}
