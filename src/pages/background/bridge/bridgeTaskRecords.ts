/**
 * Session/local record schemas and parsers for `bridgeTaskStore.ts`.
 */
import {
  type BridgeSite,
  type ErrorCode,
  type OpName,
  type SwitchableMode,
  type TaskResultRequest,
  isBridgeSite,
  isErrorCode,
  isOpName,
} from '@/features/bridge/protocol';

export type BridgeTaskState = 'acked' | 'running';

export interface BridgeTaskBlob {
  readonly blobId: string;
  readonly size: number;
}

export type BridgeTaskPhase = 'awaiting-hello' | 'ready' | 'restoring-mode' | 'closing';
const PHASES: readonly BridgeTaskPhase[] = ['awaiting-hello', 'ready', 'restoring-mode', 'closing'];

export interface BridgeTaskRecord {
  readonly taskId: string;
  readonly jobId: string;
  readonly op: OpName;
  readonly state: BridgeTaskState;
  readonly startedAt: number;
  /** Absolute time after which the background gives the task up as `timeout`. */
  readonly deadline: number;
  readonly lastProgressAt: number;
  readonly progressSeq: number;
  /** Target site for the task; omitted in pre-multisite records (defaults to `'chatgpt'`). */
  readonly site?: BridgeSite;
  readonly tabId?: number;
  readonly documentId?: string;
  readonly docNonce?: string;
  readonly leaseId?: string;
  readonly phase?: BridgeTaskPhase;
  readonly expectConversationId?: string;
  readonly tempChat?: boolean;
  readonly cancelling?: ErrorCode;
  /** `composer.attach`: the blobs its params name, the only ones its page may read. */
  readonly blobs?: readonly BridgeTaskBlob[];
  /** `files.download`: the one blob its page created, the only one it may write and commit. */
  readonly download?: BridgeTaskBlob;
  /** The paired server that sent the task; only it hears about the task. */
  readonly serverId?: string;
}

export interface BridgeTabRecord {
  readonly tabId: number;
  /** The job whose `conversation.open` created the tab; only it may close the tab. */
  readonly jobId: string;
  readonly openedAt: number;
  /** Site this tab was opened for; omitted in pre-multisite records (defaults to `'chatgpt'`). */
  readonly site?: BridgeSite;
  readonly docNonce?: string;
  readonly documentId?: string;
  /** The mode a bridge op switched this tab away from; restored before the tab closes. */
  readonly restoreMode?: SwitchableMode;
}

/** A job that opened a tab of its own. */
export interface BridgeTabOwner {
  readonly jobId: string;
  readonly tabId: number;
  readonly parallel?: true;
}

export interface OutboxEntry {
  readonly taskId: string;
  readonly result: TaskResultRequest;
  readonly at: number;
  readonly serverId?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
const isInt = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value);
export const isNonEmptyText = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0;
const optional = <T>(value: unknown, guard: (v: unknown) => v is T): boolean =>
  value === undefined || guard(value);
const optionalValue = <T>(value: unknown, guard: (v: unknown) => v is T): T | undefined =>
  guard(value) ? value : undefined;
const isBoolean = (value: unknown): value is boolean => typeof value === 'boolean';
const isPhase = (value: unknown): value is BridgeTaskPhase =>
  typeof value === 'string' && (PHASES as readonly string[]).includes(value);
const isSwitchable = (value: unknown): value is SwitchableMode =>
  value === 'chat' || value === 'work' || value === 'task';
const isTaskBlob = (blob: unknown): blob is BridgeTaskBlob =>
  isRecord(blob) && isNonEmptyText(blob.blobId) && isInt(blob.size);
const isTaskBlobs = (value: unknown): value is BridgeTaskBlob[] =>
  Array.isArray(value) && value.every(isTaskBlob);

export function parseTaskRecord(raw: unknown): BridgeTaskRecord | null {
  if (!isRecord(raw)) return null;
  if (
    !isNonEmptyText(raw.taskId) ||
    !isNonEmptyText(raw.jobId) ||
    !isOpName(raw.op) ||
    (raw.state !== 'acked' && raw.state !== 'running') ||
    !isInt(raw.startedAt) ||
    !isInt(raw.deadline) ||
    !isInt(raw.lastProgressAt) ||
    !isInt(raw.progressSeq) ||
    !optional(raw.site, isBridgeSite) ||
    !optional(raw.tabId, isInt) ||
    !optional(raw.documentId, isNonEmptyText) ||
    !optional(raw.docNonce, isNonEmptyText) ||
    !optional(raw.leaseId, isNonEmptyText) ||
    !optional(raw.phase, isPhase) ||
    !optional(raw.expectConversationId, isNonEmptyText) ||
    !optional(raw.tempChat, isBoolean) ||
    !optional(raw.cancelling, isErrorCode) ||
    !optional(raw.blobs, isTaskBlobs) ||
    !optional(raw.download, isTaskBlob) ||
    !optional(raw.serverId, isNonEmptyText)
  ) {
    return null;
  }
  const site = optionalValue(raw.site, isBridgeSite);
  const tabId = optionalValue(raw.tabId, isInt);
  const documentId = optionalValue(raw.documentId, isNonEmptyText);
  const docNonce = optionalValue(raw.docNonce, isNonEmptyText);
  const leaseId = optionalValue(raw.leaseId, isNonEmptyText);
  const phase = optionalValue(raw.phase, isPhase);
  const expectConversationId = optionalValue(raw.expectConversationId, isNonEmptyText);
  const tempChat = optionalValue(raw.tempChat, isBoolean);
  const cancelling = optionalValue(raw.cancelling, isErrorCode);
  const blobs = optionalValue(raw.blobs, isTaskBlobs);
  const download = optionalValue(raw.download, isTaskBlob);
  const serverId = optionalValue(raw.serverId, isNonEmptyText);
  return {
    taskId: raw.taskId,
    jobId: raw.jobId,
    op: raw.op,
    state: raw.state,
    startedAt: raw.startedAt,
    deadline: raw.deadline,
    lastProgressAt: raw.lastProgressAt,
    progressSeq: raw.progressSeq,
    ...(site !== undefined ? { site } : {}),
    ...(tabId !== undefined ? { tabId } : {}),
    ...(documentId !== undefined ? { documentId } : {}),
    ...(docNonce !== undefined ? { docNonce } : {}),
    ...(leaseId !== undefined ? { leaseId } : {}),
    ...(phase !== undefined ? { phase } : {}),
    ...(expectConversationId !== undefined ? { expectConversationId } : {}),
    ...(tempChat !== undefined ? { tempChat } : {}),
    ...(cancelling !== undefined ? { cancelling } : {}),
    ...(blobs !== undefined ? { blobs } : {}),
    ...(download !== undefined ? { download } : {}),
    ...(serverId !== undefined ? { serverId } : {}),
  };
}

export function parseTabRecord(raw: unknown): BridgeTabRecord | null {
  if (!isRecord(raw)) return null;
  if (
    !isInt(raw.tabId) ||
    !isNonEmptyText(raw.jobId) ||
    !isInt(raw.openedAt) ||
    !optional(raw.site, isBridgeSite) ||
    !optional(raw.docNonce, isNonEmptyText) ||
    !optional(raw.documentId, isNonEmptyText) ||
    !optional(raw.restoreMode, isSwitchable)
  ) {
    return null;
  }
  const site = optionalValue(raw.site, isBridgeSite);
  const docNonce = optionalValue(raw.docNonce, isNonEmptyText);
  const documentId = optionalValue(raw.documentId, isNonEmptyText);
  const restoreMode = optionalValue(raw.restoreMode, isSwitchable);
  return {
    tabId: raw.tabId,
    jobId: raw.jobId,
    openedAt: raw.openedAt,
    ...(site !== undefined ? { site } : {}),
    ...(docNonce !== undefined ? { docNonce } : {}),
    ...(documentId !== undefined ? { documentId } : {}),
    ...(restoreMode !== undefined ? { restoreMode } : {}),
  };
}

export function parseTabOwner(raw: unknown): BridgeTabOwner | null {
  if (!isRecord(raw) || !isNonEmptyText(raw.jobId) || !isInt(raw.tabId)) return null;
  return {
    jobId: raw.jobId,
    tabId: raw.tabId,
    ...(raw.parallel === true ? { parallel: true } : {}),
  };
}

export function parseList<T>(raw: unknown, parse: (entry: unknown) => T | null): T[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((entry) => {
    const parsed = parse(entry);
    return parsed ? [parsed] : [];
  });
}

export function parseOutbox(raw: unknown): OutboxEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (entry): entry is OutboxEntry =>
      isRecord(entry) &&
      isNonEmptyText(entry.taskId) &&
      isRecord(entry.result) &&
      isInt(entry.at) &&
      optional(entry.serverId, isNonEmptyText),
  );
}
