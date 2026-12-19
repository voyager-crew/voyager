export const DEFAULT_CONTEXT_SYNC_PORT = 3030;
export const MIN_CONTEXT_SYNC_PORT = 1;
export const MAX_CONTEXT_SYNC_PORT = 65535;

/** Older settings may contain a canonical decimal string. Never interpolate arbitrary storage into a URL. */
export function contextSyncPort(value: unknown): number | null {
  const n = typeof value === 'string' && /^[1-9][0-9]{0,4}$/.test(value) ? Number(value) : value;
  return typeof n === 'number' &&
    Number.isInteger(n) &&
    n >= MIN_CONTEXT_SYNC_PORT &&
    n <= MAX_CONTEXT_SYNC_PORT
    ? n
    : null;
}

export function storedContextSyncPort(value: unknown): number | null {
  return value === undefined ? DEFAULT_CONTEXT_SYNC_PORT : contextSyncPort(value);
}

export function contextSyncUrl(port: number): string {
  if (contextSyncPort(port) !== port) throw new Error('Invalid CoBridge port');
  return `http://127.0.0.1:${port}/sync`;
}

export function isContextSyncUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const match = /^http:\/\/127\.0\.0\.1:([0-9]{1,5})\/sync$/.exec(value);
  const port = match ? contextSyncPort(match[1]) : null;
  return port !== null && value === contextSyncUrl(port);
}
