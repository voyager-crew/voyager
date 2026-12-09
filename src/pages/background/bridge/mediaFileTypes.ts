/**
 * Media types and file names for the background media relay: which content
 * types it carries, and the name a downloaded file is stored under.
 */
const FALLBACK_MIME = 'application/octet-stream';

const MIME_EXTENSIONS: Readonly<Record<string, string>> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/svg+xml': 'svg',
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
  'audio/mp4': 'm4a',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/ogg': 'ogg',
  'audio/aac': 'aac',
  'audio/flac': 'flac',
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'application/pdf': 'pdf',
};

const EXT_MIMES: Readonly<Record<string, string>> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  aac: 'audio/aac',
  flac: 'audio/flac',
  mp4: 'video/mp4',
  webm: 'video/webm',
  pdf: 'application/pdf',
};

export function normalizeMime(raw: string | null | undefined, url: URL): string {
  const base = raw?.split(';', 1)[0]?.trim().toLowerCase() ?? '';
  if (base && base !== FALLBACK_MIME) return base.slice(0, 255);
  const ext = url.pathname.split('.').pop()?.toLowerCase() ?? '';
  return EXT_MIMES[ext] ?? (base || FALLBACK_MIME);
}

export function isAllowedMediaMime(mime: string): boolean {
  return (
    mime.startsWith('image/') ||
    mime.startsWith('video/') ||
    mime.startsWith('audio/') ||
    mime === FALLBACK_MIME ||
    mime === 'application/pdf'
  );
}

export function filenameFromUrlOrHeader(
  url: URL,
  header: string | null,
  fallback: unknown,
): string {
  const dispMatch = /filename\*?=(?:UTF-8''|")?([^";\r\n"]+)/i.exec(header ?? '');
  if (dispMatch?.[1]) {
    try {
      return decodeURIComponent(dispMatch[1].trim());
    } catch {
      return dispMatch[1].trim();
    }
  }
  const seg = url.pathname.split('/').filter(Boolean).at(-1);
  if (seg && seg.length <= 180) {
    try {
      return decodeURIComponent(seg);
    } catch {
      return seg;
    }
  }
  return typeof fallback === 'string' ? fallback : '';
}

export function sanitizeName(raw: string, mime: string): string {
  const cleaned =
    raw
      .replace(/[/\\\0]/g, '_')
      .replace(/^\.+/, '')
      .trim() || 'artifact';
  const trimmed = cleaned.slice(0, 240);
  if (/\.[a-z0-9]{1,8}$/i.test(trimmed)) return trimmed.slice(0, 255);
  const ext = MIME_EXTENSIONS[mime];
  return ext ? `${trimmed}.${ext}`.slice(0, 255) : trimmed.slice(0, 255);
}
